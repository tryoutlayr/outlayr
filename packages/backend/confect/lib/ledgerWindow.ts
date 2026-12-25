import { homeHistoryOf, ledgerCutoff } from "@outlayr/money/ledger-cells";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { isBoolean, isNumber, isString } from "effect/Predicate";

import type { MutationCtx, QueryCtx } from "../../convex/_generated/server";
import type { LedgerWindowsDoc } from "../_generated/docs";
import { PULL_PAGE_MAX, toWire } from "../sync";
import { compactRows, expandRows } from "./compactSync";
import type { Block } from "./compactSync";
import { heldBySeed } from "./ledgerCells";
import type { SeedHold } from "./ledgerCells";
import type { HomeHistory } from "./openingCell";
import { refuseWhileDeleting } from "./syncGuards";

const MAX_BYTES = 768 * 1024;
const MAX_DELTA = 256;
const WINDOW_VERSION = 1;

const savedWindow = (ctx: QueryCtx, userId: string) =>
    ctx.db
        .query("ledgerWindows")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .unique();

const windowView = (saved: LedgerWindowsDoc | null) => (saved?.version === WINDOW_VERSION ? saved : null);

async function currentWindow(ctx: QueryCtx, userId: string) {
    return windowView(await savedWindow(ctx, userId));
}

const inWindow = (row: ReturnType<typeof toWire>, since: number) =>
    row.deletedAt === null &&
    isNumber(row.fields.date) &&
    row.fields.date >= since &&
    row.fields.date < Number.POSITIVE_INFINITY;

const byDate = (ctx: QueryCtx, userId: string, since: number) =>
    ctx.db
        .query("transactions")
        .withIndex("by_user_and_deletedAt_and_date", (q) =>
            q.eq("userId", userId).eq("deletedAt", null).gte("date", since).lt("date", Number.POSITIVE_INFINITY)
        );

// A recent-only copy can never advance the sync cursor past omitted tombstones or older entries.
export async function completeTransactions(ctx: QueryCtx, userId: string, cursor: number) {
    const state = await ctx.db
        .query("syncState")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .unique();
    if (!state) {
        return null;
    }
    const head = state.nextSeq - 1;
    const saved = cursor > 0 && head - cursor <= MAX_DELTA ? null : await currentWindow(ctx, userId);
    const snapshot =
        saved?.complete && saved.packed && saved.through === head ? { packed: saved.packed, through: head } : null;
    return { head, snapshot };
}

// Filter the stored columns before building documents. A skipped transaction still advances a page's cursor.
function selectTransactions(packed: string, include: (row: Parameters<typeof heldBySeed>[2]) => boolean) {
    let cursor = 0;
    const blocks: Block[] = JSON.parse(packed);
    const selectedBlocks = blocks.flatMap(({ table, columns, headers }) => {
        const selected: number[] = [];
        const dates = columns.date;
        const types = columns.recurringType;
        for (const [index, header] of headers.entries()) {
            const date = Array.isArray(dates) ? dates[index] : dates;
            const type = Array.isArray(types) ? types[index] : types;
            const { 0: seq, 4: deletedAt } = header;
            cursor = Math.max(cursor, seq);
            if (
                include({
                    seq,
                    deletedAt,
                    ...(isNumber(date) && { date }),
                    ...(isNumber(type) && { recurringType: type }),
                })
            ) {
                selected.push(index);
            }
        }
        if (selected.length === 0) {
            return [];
        }
        if (selected.length === headers.length) {
            return [{ table, columns, headers }];
        }
        const keep = <T>(values: T[]) =>
            selected.map((index) => {
                const value = values[index];
                if (value === undefined) {
                    throw new Error("Missing projected transaction value");
                }
                return value;
            });
        return [
            {
                table,
                headers: keep(headers),
                columns: Object.fromEntries(
                    Object.entries(columns).map(([key, column]) => [key, Array.isArray(column) ? keep(column) : column])
                ),
            },
        ];
    });
    return { blocks: selectedBlocks, cursor };
}

export function snapshotPage(packed: string, seed?: SeedHold) {
    return selectTransactions(packed, (row) => !seed || !heldBySeed(seed, "transactions", row));
}

// Live recurring rows already come from the schedule index, including ones before the cutoff.
function recentBlocks(packed: string, since: number) {
    return selectTransactions(
        packed,
        ({ date, deletedAt, recurringType }) =>
            deletedAt === null &&
            date !== undefined &&
            date >= since &&
            (recurringType === undefined || recurringType <= RECURRING_TYPE.none)
    ).blocks;
}

export async function windowTransactions(
    ctx: QueryCtx,
    userId: string,
    since: number,
    through: number,
    personal: boolean,
    compact: boolean,
    home = false
) {
    const saved = personal ? await currentWindow(ctx, userId) : null;
    const current = saved && saved.through === through && (saved.complete || saved.since <= since);
    if (current && saved.packed) {
        const { packed } = saved;
        const history: typeof HomeHistory.Type | undefined =
            compact && home && saved.home && saved.since === since ? JSON.parse(saved.home) : undefined;
        return compact
            ? {
                  history,
                  blocks: (from: number) => recentBlocks(packed, from),
                  rows: [],
                  prepare:
                      saved.complete === undefined || (home && (saved.since !== since || saved.home === undefined)),
              }
            : { rows: expandRows(packed).filter((row) => inWindow(row, since)), prepare: false };
    }
    // Convex allows one bulk page. A partial result cannot vouch for the whole window.
    const page = await byDate(ctx, userId, since).paginate({ cursor: null, numItems: PULL_PAGE_MAX });
    const docs =
        page.isDone && page.pageStatus !== "SplitRequired" ? page.page : await byDate(ctx, userId, since).collect();
    return { rows: docs.map((doc) => toWire("transactions", doc)), prepare: compact && personal && !current };
}

function packedRows(rows: ReturnType<typeof toWire>[]) {
    const packed = rows.length <= PULL_PAGE_MAX ? compactRows(rows, true).packed : undefined;
    return packed && new TextEncoder().encode(packed).byteLength <= MAX_BYTES ? packed : null;
}

function summarizeHome(rows: ReturnType<typeof toWire>[], since: number) {
    const start = new Date(since);
    const until = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 11, 1);
    const entries = [];
    let recent = 0;
    let currencyCode: string | undefined;
    for (const row of rows) {
        if (!inWindow(row, since)) {
            continue;
        }
        const { date, amount, accountId, income, currency, recurringType } = row.fields;
        if (
            !isNumber(date) ||
            !isNumber(amount) ||
            !isBoolean(income) ||
            !isString(currency) ||
            (currencyCode !== undefined && currencyCode !== currency) ||
            (accountId !== null && !isString(accountId))
        ) {
            return null;
        }
        currencyCode = currency;
        if (date >= until) {
            recent += 1;
        } else {
            // Recurring entries travel in full even before the cutoff. Folding one would double count it.
            if (isNumber(recurringType) && recurringType > RECURRING_TYPE.none) {
                return null;
            }
            entries.push({ accountId, amount, currency, date, income });
        }
    }
    const history = recent >= 6 && homeHistoryOf(entries, since, until);
    if (!history) {
        return null;
    }
    const summary = JSON.stringify(history);
    return new TextEncoder().encode(summary).byteLength <= 32 * 1024 ? summary : null;
}

function packWindow(rows: ReturnType<typeof toWire>[], complete: boolean, since: number) {
    if (complete) {
        const packed = packedRows(rows);
        if (packed) {
            return { complete, packed, home: summarizeHome(rows, since) };
        }
    }
    const packed = packedRows(rows.filter((row) => inWindow(row, since)));
    return { complete: false, packed, home: packed && summarizeHome(rows, since) };
}

async function nextWindow(
    ctx: MutationCtx,
    userId: string,
    since: number,
    through: number,
    saved: LedgerWindowsDoc | null
) {
    if (
        saved?.complete !== undefined &&
        saved.home !== undefined &&
        saved.since === since &&
        saved.through === through
    ) {
        return;
    }
    if (saved?.packed && saved.complete !== undefined && saved.since <= since && saved.through <= through) {
        const delta = await ctx.db
            .query("transactions")
            .withIndex("by_user_and_seq", (q) => q.eq("userId", userId).gt("seq", saved.through))
            .take(MAX_DELTA + 1);
        if (delta.length <= MAX_DELTA) {
            const changed = new Set(delta.map((row) => row.localId));
            const kept = expandRows(saved.packed).filter((row) => !changed.has(row.localId));
            const rows = [...kept, ...delta.map((doc) => toWire("transactions", doc))];
            return packWindow(rows, saved.complete, since);
        }
    }
    // The clock bounds the number of transactions, including deleted ones. Large ledgers keep a recent window.
    const complete = through <= PULL_PAGE_MAX;
    const source = complete
        ? ctx.db.query("transactions").withIndex("by_user_and_seq", (q) => q.eq("userId", userId))
        : byDate(ctx, userId, since);
    const page = await source.paginate({
        cursor: null,
        numItems: PULL_PAGE_MAX,
        maximumBytesRead: 6 * 1024 * 1024,
    });
    return page.isDone && page.pageStatus !== "SplitRequired"
        ? packWindow(
              page.page.map((doc) => toWire("transactions", doc)),
              complete,
              since
          )
        : { complete: false, packed: null, home: null };
}

// Run outside the original write and balance projection. A failed or oversized snapshot only costs a live read.
export const projectTransactions = Effect.fn("LedgerWindow.projectTransactions")(function* projectTransactions(
    ctx: MutationCtx,
    userId: string
) {
    if (userId.includes(":")) {
        return;
    }
    yield* refuseWhileDeleting(userId);
    const since = ledgerCutoff(yield* Clock.currentTimeMillis, 13);
    yield* Effect.promise(async () => {
        const state = await ctx.db
            .query("syncState")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .unique();
        if (!state || state.cells?.building || state.cells?.pending) {
            return;
        }
        const through = state.nextSeq - 1;
        const saved = await savedWindow(ctx, userId);
        const projection = await nextWindow(ctx, userId, since, through, windowView(saved));
        if (!projection) {
            return;
        }
        const window = { ...projection, since, through, userId, version: WINDOW_VERSION };
        await (saved ? ctx.db.replace(saved._id, window) : ctx.db.insert("ledgerWindows", window));
    });
});
