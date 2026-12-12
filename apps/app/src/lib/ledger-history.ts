import type { DbClient, DehydratedDbState } from "@tanstack/react-db";
import { isNumber, isObject, isString } from "effect/Predicate";
import * as Schema from "effect/Schema";

import { isSavedCursor } from "./ledger-sync";
import type { PulledPage, Seeded } from "./ledger-sync";
import { readLedgerCopy, saveLedgerCopy } from "./ledger-vault";
import { lightSince } from "./ledger-window";

// pullRecent already provides the other synced tables in full. Rates have a separate clock.
const tables = ["transactions", "transfers", "outsideMoves", "outsidePayments", "transactionTags"] as const;
const collections = new Set(tables.map((table) => `ledger.${table}`));
const transactions = "ledger.transactions";
const savedThrough = new WeakMap<DbClient, number>();

export const HISTORY_COOKIE = "outlayr-history-v1";

const isHistory = Schema.is(
    Schema.Struct({
        cursor: Schema.Number,
        hints: Schema.optional(Schema.Array(Schema.String)),
        chunks: Schema.Array(
            Schema.Struct({
                collectionId: Schema.String,
                rows: Schema.Array(
                    Schema.Struct({
                        key: Schema.String,
                        value: Schema.Struct({ localId: Schema.String, seq: Schema.Number }),
                    })
                ),
            })
        ),
    })
);

const snapshot = (db: DbClient) =>
    db.dehydrate({
        shouldDehydrateCollection: (collection) => collections.has(collection.id),
        shouldDehydrateLiveQuery: () => false,
    }).collections;

function lossless<Value>(_key: string, value: Value) {
    if (
        value === undefined ||
        (isNumber(value) && (!Number.isFinite(value) || Object.is(value, -0))) ||
        value instanceof ArrayBuffer
    ) {
        throw new Error("Ledger requires the full serializer");
    }
    return value;
}

export async function transactionDigest(key: string, rows: readonly { key: string | number; value: object }[]) {
    const bytes = new TextEncoder().encode(JSON.stringify([key, rows], lossless));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function recentTransactions<Row extends { value: object }>(rows: readonly Row[], since: number) {
    return rows.filter(
        ({ value }) =>
            ("date" in value && isNumber(value.date) && value.date >= since) ||
            ("recurringType" in value && isNumber(value.recurringType) && value.recurringType > 0)
    );
}

async function rememberDigest(digest: string) {
    await window.cookieStore?.set({
        name: HISTORY_COOKIE,
        value: digest,
        path: "/",
        sameSite: "strict",
        expires: Date.now() + 3_600_000,
    });
}

export async function keepHistory(db: DbClient, key: string, cursor: number) {
    if (!Number.isSafeInteger(cursor) || cursor <= 0 || savedThrough.get(db) === cursor) {
        return;
    }
    const chunks = snapshot(db).map(({ collectionId, rows }) => ({ collectionId, rows }));
    if (chunks.length !== tables.length) {
        return;
    }
    // The DB exports committed rows. The cursor can still trail a table while another receipt is outstanding.
    const copy = { chunks, cursor };
    if (!isHistory(copy) || copy.chunks.some((chunk) => chunk.rows.some((row) => Number(row.value.seq) > cursor))) {
        return;
    }
    // DB iteration follows the local index. The server's full seed walks the sequence clock.
    const rows = copy.chunks.find((chunk) => chunk.collectionId === transactions)?.rows;
    rows?.sort((a, b) => Number(a.value.seq) - Number(b.value.seq));
    const now = Date.now();
    const hints = rows?.length
        ? await Promise.all([
              transactionDigest(key, rows),
              transactionDigest(key, recentTransactions(rows, lightSince("/accounts", now))),
              transactionDigest(key, recentTransactions(rows, lightSince("/transactions", now))),
          ])
        : [];
    const stored = await saveLedgerCopy(key, JSON.stringify({ ...copy, hints }, lossless));
    if (stored) {
        savedThrough.set(db, cursor);
        if (hints.length) {
            await rememberDigest(hints.join("."));
        }
    }
}

async function readCopy(key: string) {
    const text = await readLedgerCopy(key);
    if (!text) {
        return null;
    }
    const copy: unknown = JSON.parse(text);
    if (
        !isHistory(copy) ||
        !Number.isSafeInteger(copy.cursor) ||
        copy.cursor <= 0 ||
        copy.chunks.length !== tables.length ||
        new Set(copy.chunks.map((chunk) => chunk.collectionId)).size !== tables.length ||
        copy.chunks.some(
            (chunk) =>
                !collections.has(chunk.collectionId) ||
                chunk.rows.some(({ key: id, value }) => id !== value.localId || value.seq > copy.cursor)
        )
    ) {
        return null;
    }
    return copy;
}

type HistoryCopy = NonNullable<Awaited<ReturnType<typeof readCopy>>>;
const restored = new WeakMap<DbClient, { key: string; copy: HistoryCopy }>();

// At the same authenticated clock the server and the encrypted copy cover every table together.
// Populate the actual rows before advancing their cursors. The live subscription still starts at that clock.
function completeSeed(chunks: DehydratedDbState["collections"], seed: Seeded, copy: HistoryCopy) {
    if (seed.through !== copy.cursor) {
        return false;
    }
    const current = new Set(seed.tables.map((table) => `ledger.${table}`));
    const history = new Map(copy.chunks.map((part) => [part.collectionId, part.rows]));
    const ledger = chunks.filter((item) => isSavedCursor(item.syncMeta));
    if (ledger.some((item) => !current.has(item.collectionId) && !history.has(item.collectionId))) {
        return false;
    }
    for (const item of ledger) {
        const rows = history.get(item.collectionId);
        if (rows) {
            item.rows = [...rows];
        }
        if (isSavedCursor(item.syncMeta)) {
            item.syncMeta = { cursor: copy.cursor, ...(item.syncMeta.copyKey && { copyKey: item.syncMeta.copyKey }) };
        }
    }
    return true;
}

export async function readHistory(db: DbClient, key: string, seed: Seeded) {
    const found = restored.get(db);
    restored.delete(db);
    const copy = found?.key === key ? found.copy : await readCopy(key);
    if (!copy || copy.cursor > seed.through) {
        return null;
    }
    return {
        cursor: copy.cursor,
        apply: (page: PulledPage) => {
            savedThrough.set(db, copy.cursor);
            const present = new Map(
                snapshot(db).map((chunk) => [chunk.collectionId, new Set(chunk.rows.map((row) => row.key))])
            );
            for (const row of page.rows) {
                present.get(`ledger.${row.table}`)?.add(row.localId);
            }
            db.hydrate({
                collections: copy.chunks.map(({ collectionId, rows }) => ({
                    collectionId,
                    rows: rows.filter((row) => !present.get(collectionId)?.has(row.key)),
                })),
            });
        },
    };
}

// The cookie is only a hint. Another tab can replace the encrypted slot before hydration.
export async function restoreTransactions(db: DbClient, { collections: chunks }: DehydratedDbState) {
    const chunk = chunks.find((item) => item.collectionId === transactions);
    const meta = chunk?.syncMeta;
    if (!chunk || !isObject(meta) || !isString(meta.historyDigest)) {
        return;
    }
    const account = chunks.find((item) => item.collectionId === "ledger.accounts")?.syncMeta;
    if (isObject(account) && isString(account.copyKey)) {
        const copy = await readCopy(account.copyKey).catch(() => null);
        const all = copy?.chunks.find((item) => item.collectionId === transactions)?.rows;
        const seed = isSavedCursor(meta) ? meta.seeded : undefined;
        const rows = seed && all ? recentTransactions(all, seed.since) : all;
        if (copy && rows && (await transactionDigest(account.copyKey, rows).catch(() => null)) === meta.historyDigest) {
            if (!seed || !completeSeed(chunks, seed, copy)) {
                chunk.rows = [...rows];
                if (seed) {
                    restored.set(db, { key: account.copyKey, copy });
                }
            }
            if (copy.cursor === (seed?.through ?? meta.cursor)) {
                savedThrough.set(db, copy.cursor);
                // Consuming one window must not discard the hints for the next page.
                const hints = copy.hints?.includes(meta.historyDigest) ? copy.hints.join(".") : meta.historyDigest;
                void rememberDigest(hints).catch(() => undefined);
            }
            return;
        }
    }
    // The server consumed the hint, so a reload always requests the full seed.
    // Keep the incomplete seed out of the router while the replacement document loads.
    return new Promise<never>(() => {
        window.location.reload();
    });
}
