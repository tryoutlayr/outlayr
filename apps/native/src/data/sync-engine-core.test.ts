import { generateSchedule } from "@outlayr/money/installments";
import { feePeriod, occurrenceFeeId, occurrenceId, occurrenceRow } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { ConvexError } from "convex/values";
import { eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import {
    accounts,
    budgets,
    categories,
    installmentPlans,
    installments,
    mainBudget,
    outbox,
    savingsGoals,
    tags,
    transactionPhotos,
    transactions,
    transactionTags,
    transfers,
} from "@/db/schema";
import { migratedDatabase, storeMetaText, transactionalDatabase } from "@/db/test-database";
import { asCloudCall } from "@/lib/fake-cloud";
import { watchable } from "@/lib/test-watch";

import {
    FIELDS_BY_TABLE,
    IMAGE_KEY_TABLES,
    incomingWins,
    SYNCED_TABLES as CONVEX_SYNCED_TABLES,
} from "../../../../packages/backend/confect/lib/syncTables";
import { PUSH_BATCH_LIMIT as CONVEX_PUSH_BATCH_LIMIT } from "../../../../packages/backend/confect/sync";
import { accountsRepo } from "./accounts-core";
import { Meta } from "./app-meta-core";
import { attachmentsRepo } from "./attachments-core";
import { eraseLedger } from "./erase-core";
import { installmentsRepo, readPlans } from "./installments-core";
import * as Ledger from "./ledger-zone";
import { backfillAllRecurring, backfillRecurring } from "./recurrence-backfill";
import { refileDays, watchLedgerDays } from "./refile-days";
import { splitsRepo } from "./splits-core";
import {
    applyPulledRows,
    drainOutbox,
    ID_CHUNK,
    incomingWinsLocally,
    PUSH_BATCH_LIMIT,
    pullAndApply,
    runSync,
    SyncSignedOut,
} from "./sync-engine-core";
import type { PullFn, PulledRow, PushFn, WireRow } from "./sync-engine-core";
import {
    enqueueAllForSync,
    getSyncCursor,
    outboxPendingCount,
    setSyncCursor,
    setSyncEnabled,
} from "./sync-outbox-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";
import { tagsRepo } from "./tags-core";
import { deletedTransactionsQuery, transactionsRepo } from "./transactions-core";

const makeDb = (): Database => migratedDatabase();

/** A minimal server using the real `incomingWins`; the Convex handler is tested in `confect/sync.test.ts`. */
function makeServer() {
    const rows = new Map<string, PulledRow>();
    let nextSeq = 1;

    const push = async ({ deviceId, rows: pushed }: Parameters<PushFn>[0]) => {
        let accepted = 0;
        let skipped = 0;
        for (const row of pushed) {
            const key = `${row.table} ${row.localId}`;
            const existing = rows.get(key);
            if (!incomingWins({ ...row, deviceId }, existing ?? null)) {
                skipped += 1;
                continue;
            }
            rows.set(key, {
                ...row,
                deviceId,
                fields: { ...existing?.fields, ...row.fields },
                restoredAt: row.restoredAt ?? null,
                seq: nextSeq,
            });
            nextSeq += 1;
            accepted += 1;
        }
        return { accepted, nextSeq, skipped };
    };

    const pull = async ({ cursor, limit, tables }: Parameters<PullFn>[0]) => {
        const after = [...rows.values()]
            .filter((row) => row.seq > cursor && (tables === undefined || tables.includes(row.table)))
            .sort((a, b) => a.seq - b.seq);
        const page = after.slice(0, limit);
        return {
            cursor: page.at(-1)?.seq ?? cursor,
            hasMore: after.length > page.length,
            rows: page,
        };
    };

    const pushFn: PushFn = asCloudCall(push);
    const pullFn: PullFn = asCloudCall(pull);

    return { pull, pullFn, push, pushFn, rows, transport: { pull: pullFn, push: pushFn } };
}

const AT = (ms: number) => new Date(ms);

const eqId = (id: string) => eq(transactions.id, id);

async function addTransaction(
    db: Database,
    id: string,
    overrides: Partial<typeof transactions.$inferInsert> = {}
): Promise<void> {
    await db.insert(transactions).values({
        amount: 10,
        date: AT(1000),
        day: AT(1000),
        id,
        income: false,
        month: AT(1000),
        note: id,
        updatedAt: AT(1000),
        ...overrides,
    });
}

async function splitDinner(db: Database) {
    await db.insert(accounts).values([
        {
            currency: "USD",
            dateCreated: AT(1000),
            id: "a",
            initialBalanceDate: AT(1000),
            name: "A",
            updatedAt: AT(1000),
        },
        {
            currency: "USD",
            dateCreated: AT(1000),
            id: "b",
            initialBalanceDate: AT(1000),
            name: "B",
            updatedAt: AT(1000),
        },
    ]);
    await addTransaction(db, "dinner");
    await db.insert(transfers).values({
        date: AT(1000),
        dateCreated: AT(1000),
        day: AT(1000),
        fromAccountId: "a",
        fromAmount: 40,
        fromCurrency: "USD",
        id: "loan",
        month: AT(1000),
        splitForId: "dinner",
        toAccountId: "b",
        toAmount: 40,
        toCurrency: "USD",
        updatedAt: AT(1000),
    });
}

function pages(...served: PulledRow[][]): PullFn {
    let cursor = 0;
    return asCloudCall(async () => {
        const rows = served[cursor] ?? [];
        cursor += 1;
        return { cursor, hasMore: cursor < served.length, rows };
    });
}

function txRow(
    localId: string,
    seq: number,
    updatedAt: number,
    overrides: {
        deletedAt?: number | null;
        deviceId?: string;
        fields?: Record<string, unknown>;
        restoredAt?: number | null;
    } = {}
): PulledRow {
    return {
        deletedAt: overrides.deletedAt ?? null,
        restoredAt: overrides.restoredAt ?? null,
        deviceId: overrides.deviceId ?? "device-b",
        fields: {
            amount: 10,
            amountUsd: null,
            categoryId: null,
            currency: null,
            customColor: null,
            date: 1000,
            day: 1000,
            details: null,
            emoji: null,
            exchangeRate: null,
            exchangeRateType: null,
            icon: null,
            imageColor: null,
            imageUri: null,
            income: false,
            month: 1000,
            note: localId,
            onceRecurring: false,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: 0,
            ...overrides.fields,
        },
        localId,
        seq,
        table: "transactions",
        updatedAt,
    };
}

function metaRow(key: string, seq: number, updatedAt: number, value: string | null): PulledRow {
    return {
        deletedAt: null,
        deviceId: "device-b",
        fields: { value },
        localId: key,
        seq,
        table: "appMeta",
        updatedAt,
    };
}

describe("the replicated column set", () => {
    it.each(SYNCED_TABLES)("pushes the columns the Convex %s table accepts", (table) => {
        expect([...SYNCED_SPECS[table].fields].sort()).toStrictEqual(Object.keys(FIELDS_BY_TABLE[table]).sort());
    });

    it("replicates the tables Convex syncs, in batches it accepts", () => {
        expect([...SYNCED_TABLES].sort()).toStrictEqual([...CONVEX_SYNCED_TABLES].sort());
        expect(PUSH_BATCH_LIMIT).toBeLessThanOrEqual(CONVEX_PUSH_BATCH_LIMIT);
    });

    it("keeps the bytes of every photo key a row can name", () => {
        const photoTables = SYNCED_TABLES.filter((table) => SYNCED_SPECS[table].photos !== null);
        expect(photoTables.sort()).toStrictEqual([...IMAGE_KEY_TABLES].sort());
    });
});

describe("incomingWinsLocally", () => {
    it("r1 — a tombstone is absorbing in both directions", () => {
        expect(incomingWinsLocally({ deletedAt: 1, updatedAt: 1 }, { deletedAt: null, updatedAt: 999 }, false)).toBe(
            true
        );
        expect(incomingWinsLocally({ deletedAt: null, updatedAt: 999 }, { deletedAt: 1, updatedAt: 1 }, false)).toBe(
            false
        );
    });

    it("r2 — the greater updatedAt takes the row", () => {
        expect(incomingWinsLocally({ deletedAt: null, updatedAt: 2 }, { deletedAt: null, updatedAt: 1 }, false)).toBe(
            true
        );
        expect(incomingWinsLocally({ deletedAt: null, updatedAt: 1 }, { deletedAt: null, updatedAt: 2 }, false)).toBe(
            false
        );
    });

    it("keeps an unsent local edit on an exact tie", () => {
        expect(incomingWinsLocally({ deletedAt: null, updatedAt: 5 }, { deletedAt: null, updatedAt: 5 }, true)).toBe(
            false
        );
        expect(incomingWinsLocally({ deletedAt: null, updatedAt: 5 }, { deletedAt: null, updatedAt: 5 }, false)).toBe(
            true
        );
    });
});

// Mirrors the server's cases in `packages/backend/confect/lib/syncTables.test.ts`; the two must agree.
describe("incomingWinsLocally across a restore", () => {
    const live = (updatedAt: number, restoredAt: number | null = null) => ({ deletedAt: null, restoredAt, updatedAt });
    const deleted = (deletedAt: number, restoredAt: number | null = null) => ({
        deletedAt,
        restoredAt,
        updatedAt: deletedAt,
    });

    it.each([
        ["a restore beats the older tombstone it lifted", live(20, 20), deleted(10), true],
        ["the lifted tombstone does not undo the restore", deleted(10), live(20, 20), false],
        ["an offline edit after a delete still loses", live(12), deleted(10), false],
        ["an edit that raced the delete loses to the restore", live(30), live(20, 20), false],
        ["a delete after the restore wins", deleted(25, 20), live(20, 20), true],
        ["a delete after the restore wins with its clock behind", deleted(15, 20), live(20, 20), true],
        ["a delete that never saw the restore wins only if later", deleted(22), live(20, 20), true],
        ["a delete that never saw the restore loses if earlier", deleted(18), live(20, 20), false],
        ["a restore stamped at the delete's instant loses the tie", live(10, 10), deleted(10), false],
        // The server answers a refused restore with a tombstone keeping the restore's stamp, so it converges.
        ["a delete carrying the restore's own stamp wins the tie", deleted(10, 10), live(10, 10), true],
        ["an edit after the restore is plain R2", live(30, 20), live(20, 20), true],
    ])("%s", (_name, incoming, local, wins) => {
        expect(incomingWinsLocally(incoming, local, false)).toBe(wins);
    });
});

describe("drainOutbox", () => {
    let db: Database;
    beforeEach(() => {
        db = makeDb();
    });

    it("pushes nothing while the gate is shut", async () => {
        await addTransaction(db, "t1");
        let calls = 0;
        const push: PushFn = asCloudCall(async () => {
            calls += 1;
            return { accepted: 0, nextSeq: 1, skipped: 0 };
        });

        await expect(Effect.runPromise(drainOutbox(db, push))).resolves.toBe(0);
        expect(calls).toBe(0);
    });

    it("pushes queued rows and clears exactly what it sent", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1");
        await addTransaction(db, "t2");
        const server = makeServer();

        await expect(Effect.runPromise(drainOutbox(db, server.pushFn))).resolves.toBe(2);
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
        expect(server.rows.size).toBe(2);
    });

    it("starts no other batch once sync goes off, and keeps what is left", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(Meta.set(db, "ledgerAdoption", "ana"));
        await Effect.runPromise(Meta.set(db, "syncAccountSubject", "ana"));
        for (let index = 0; index <= PUSH_BATCH_LIMIT; index += 1) {
            await addTransaction(db, `t${index}`);
        }
        const push: PushFn = ({ rows }) =>
            setSyncEnabled(db, false).pipe(Effect.orDie, Effect.as({ accepted: rows.length, nextSeq: 1, skipped: 0 }));

        await expect(Effect.runPromise(drainOutbox(db, push))).resolves.toBe(PUSH_BATCH_LIMIT);
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    it("carries the row's own values, dates as epoch milliseconds", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1", {
            amount: 42.5,
            date: AT(5000),
            note: "lunch",
            updatedAt: AT(7000),
        });
        let seen: WireRow[] = [];
        await Effect.runPromise(
            drainOutbox(
                db,
                asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
                    seen = rows;
                    return { accepted: rows.length, nextSeq: 1, skipped: 0 };
                })
            )
        );

        const [firstSeen] = seen;
        if (firstSeen === undefined) {
            throw new Error("expected a pushed row");
        }
        expect(firstSeen.table).toBe("transactions");
        expect(firstSeen.updatedAt).toBe(7000);
        expect(firstSeen.deletedAt).toBeNull();
        expect(firstSeen.fields.amount).toBe(42.5);
        expect(firstSeen.fields.note).toBe("lunch");
        expect(firstSeen.fields.date).toBe(5000);
        expect(firstSeen.fields.categoryId).toBeNull();
        expect(Object.hasOwn(firstSeen.fields, "createdBy")).toBe(false);
    });

    it("round-trips resolved and pending custom transaction rate triples", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "resolved-custom", {
            amountUsd: 1.801802,
            exchangeRate: 55.5,
            exchangeRateType: "custom",
        });
        await addTransaction(db, "pending-custom", {
            amountUsd: null,
            exchangeRate: null,
            exchangeRateType: "custom",
        });
        let wireRows: WireRow[] = [];
        await Effect.runPromise(
            drainOutbox(
                db,
                asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
                    wireRows = rows;
                    return { accepted: rows.length, nextSeq: rows.length, skipped: 0 };
                })
            )
        );

        const target = makeDb();
        await Effect.runPromise(
            applyPulledRows(target, {
                cursor: wireRows.length,
                rows: wireRows.map((row, index) => ({ ...row, deviceId: "device-a", seq: index + 1 })),
            })
        );
        const replicated = await target.select().from(transactions);
        expect(replicated.find((row) => row.id === "resolved-custom")).toMatchObject({
            amountUsd: 1.801802,
            exchangeRate: 55.5,
            exchangeRateType: "custom",
        });
        expect(replicated.find((row) => row.id === "pending-custom")).toMatchObject({
            amountUsd: null,
            exchangeRate: null,
            exchangeRateType: "custom",
        });
    });

    it("pushes a tombstone as one", async () => {
        await addTransaction(db, "t1");
        await Effect.runPromise(setSyncEnabled(db, true));
        await db
            .update(transactions)
            .set({ deletedAt: AT(9000), updatedAt: AT(9000) })
            .where(eqId("t1"));
        let seen: WireRow[] = [];
        await Effect.runPromise(
            drainOutbox(
                db,
                asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
                    seen = rows;
                    return { accepted: rows.length, nextSeq: 1, skipped: 0 };
                })
            )
        );

        const [firstSeen] = seen;
        if (firstSeen === undefined) {
            throw new Error("expected a pushed row");
        }
        expect(firstSeen.deletedAt).toBe(9000);
    });

    it("leaves an edit that arrived mid-flight queued", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1");
        const push: PushFn = asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
            await db
                .update(transactions)
                .set({ note: "edited", updatedAt: AT(2000) })
                .where(eqId("t1"));
            return { accepted: rows.length, nextSeq: 1, skipped: 0 };
        });

        await Effect.runPromise(drainOutbox(db, push));

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    it("pages a queue longer than one batch", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        for (let i = 0; i < 501; i += 1) {
            await addTransaction(db, `t${i}`);
        }
        const batches: number[] = [];
        await Effect.runPromise(
            drainOutbox(
                db,
                asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
                    batches.push(rows.length);
                    return { accepted: rows.length, nextSeq: 1, skipped: 0 };
                })
            )
        );

        expect(batches).toStrictEqual([500, 1]);
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });

    it("keeps the queue when the push throws", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1");

        await expect(
            Effect.runPromise(
                drainOutbox(
                    db,
                    asCloudCall(async () => {
                        throw new Error("offline");
                    })
                )
            )
        ).rejects.toThrow();
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    it("pushes a setting with its offline edit time when sync resumes", async () => {
        const server = makeServer();
        vi.useFakeTimers({ toFake: ["Date"] });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        storeMetaText(db, "currency", "EUR");
        storeMetaText(db, "homeTimeZone", "America/Caracas");
        vi.setSystemTime(1000);
        await Effect.runPromise(Meta.set(db, "homeTimeZone", "Europe/Madrid"));

        vi.setSystemTime(2000);
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(enqueueAllForSync(db));
        await Effect.runPromise(drainOutbox(db, server.pushFn));

        expect(server.rows.get("appMeta homeTimeZone")?.updatedAt).toBe(1000);
        expect(server.rows.get("appMeta currency")?.updatedAt).toBe(0);
    });

    it("pushes only the account-scoped meta keys", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(Meta.set(db, "currency", "EUR"));
        await Effect.runPromise(Meta.set(db, "firstLaunch", true));
        let seen: WireRow[] = [];
        await Effect.runPromise(
            drainOutbox(
                db,
                asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
                    seen = rows;
                    return { accepted: rows.length, nextSeq: 1, skipped: 0 };
                })
            )
        );

        expect(seen.map((row) => row.localId)).toStrictEqual(["currency"]);
        const [onlySeen] = seen;
        if (onlySeen === undefined) {
            throw new Error("expected a pushed row");
        }
        expect(onlySeen.fields.value).toBe("EUR");
        expect(onlySeen.deletedAt).toBeNull();
    });
});

describe("a batch the free plan refuses", () => {
    it("keeps every queued row and records the cap until a push lands", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1");
        await addTransaction(db, "t2");
        // A session that ended before signing in again; the refusal below proves it is alive.
        await Effect.runPromise(Meta.set(db, "syncSignedOut", true));
        const refusal: PushFn = asCloudCall(async () => {
            throw new ConvexError({ code: "FREE_LIMIT_REACHED", limit: "accounts" });
        });
        const pull: PullFn = asCloudCall(async ({ cursor }: Parameters<PullFn>[0]) => ({
            cursor,
            hasMore: false,
            rows: [],
        }));

        const held = await Effect.runPromise(runSync(db, { pull, push: refusal }));

        expect(held).toMatchObject({ heldByLimit: "accounts", pushed: 0 });
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(2);
        await expect(Effect.runPromise(Meta.get(db, "syncHeldByLimit"))).resolves.toBe("accounts");
        await expect(Effect.runPromise(Meta.get(db, "syncSignedOut"))).resolves.toBe(false);

        const cleared = await Effect.runPromise(runSync(db, { pull, push: makeServer().pushFn }));

        expect(cleared.heldByLimit).toBeNull();
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
        await expect(Effect.runPromise(Meta.get(db, "syncHeldByLimit"))).resolves.toBeNull();
    });
});

describe("cross-zone occurrences", () => {
    it.each([
        { cadence: "biweekly", type: RECURRING_TYPE.weekly, year: 2025, month: 3 },
        { cadence: "monthly", type: RECURRING_TYPE.monthly, year: 2025, month: 1 },
        { cadence: "yearly", type: RECURRING_TYPE.yearly, year: 2026, month: 0 },
    ])("converges Madrid, Tokyo and the server on the same $cadence charge", async ({ type, year, month }) => {
        const server = makeServer();
        const madrid = makeDb();
        const tokyo = makeDb();
        const reader = vi.spyOn(Ledger, "ledgerZoneOf");
        onTestFinished(() => reader.mockRestore());
        const ids: string[] = [];
        for (const [db, name] of [
            [madrid, "Europe/Madrid"],
            [tokyo, "Asia/Tokyo"],
        ] as const) {
            await Effect.runPromise(Meta.set(db, "homeTimeZone", "America/Caracas"));
            await Effect.runPromise(setSyncEnabled(db, true));
            const zone = Ledger.resolveLedgerZone(null, name, true);
            reader.mockReturnValue(Effect.succeed(zone));
            const { at } = zonedCalendar(zone);
            const biweekly = type === RECURRING_TYPE.weekly;
            await addTransaction(db, "carrier", {
                date: new Date(biweekly ? "2025-03-25T00:30:00Z" : "2025-01-14T20:30:00Z"),
                recurringCoefficient: biweekly ? 2 : 1,
                onceRecurring: true,
                recurringAnchorDay: 15,
                recurringType: type,
            });
            await Effect.runPromise(backfillRecurring(db, "carrier", at(year, month, biweekly ? 8 : 15, 23)));
            const charge = (await db.select().from(transactions)).find((row) => row.id !== "carrier");
            if (!charge) {
                throw new Error("expected a scheduled charge");
            }
            ids.push(charge.id);
            await Effect.runPromise(drainOutbox(db, server.pushFn));
        }
        const [winner, loser] = ids.sort();
        expect(winner).not.toBe(loser);
        reader.mockRestore();
        const fresh = makeDb();
        await Effect.runPromise(setSyncEnabled(fresh, true));
        for (const db of [madrid, tokyo, fresh]) {
            await Effect.runPromise(pullAndApply(db, server.pullFn));
            const rows = await db.select().from(transactions);
            expect(
                rows.filter((row) => row.id !== "carrier" && row.deletedAt === null).map((row) => row.id)
            ).toStrictEqual([winner]);
            expect(rows.find((row) => row.id === loser)?.deletedAt).toBeInstanceOf(Date);
            await expect(db.select({ id: outbox.localId }).from(outbox)).resolves.toStrictEqual([{ id: loser }]);
        }
        await Effect.runPromise(drainOutbox(fresh, server.pushFn));
        const charges = [...server.rows.values()].filter(
            (row) => row.table === "transactions" && row.localId !== "carrier"
        );
        expect(charges.filter((row) => row.deletedAt === null).map((row) => row.localId)).toStrictEqual([winner]);
        expect(charges.find((row) => row.localId === loser)?.deletedAt).toStrictEqual(expect.any(Number));
        const late = makeDb();
        await Effect.runPromise(setSyncEnabled(late, true));
        await Effect.runPromise(pullAndApply(late, server.pullFn));
        const live = (await late.select().from(transactions)).filter(
            (row) => row.id !== "carrier" && row.deletedAt === null
        );
        expect(live.map((row) => row.id)).toStrictEqual([winner]);
    });

    async function pair() {
        const db = makeDb();
        await addTransaction(db, "root", {
            date: new Date(2025, 0, 15, 12),
            onceRecurring: true,
            recurringAnchorDay: 15,
            recurringType: RECURRING_TYPE.monthly,
        });
        const [source] = await db.select().from(transactions);
        if (!source) {
            throw new Error("missing source");
        }
        const at = new Date(2025, 1, 15, 12);
        const charge = occurrenceRow(source, at, true, at, undefined, 1);
        const server = makeServer();
        const left = makeDb();
        const right = makeDb();
        for (const device of [left, right]) {
            await Effect.runPromise(setSyncEnabled(device, true));
        }
        await left.insert(transactions).values({ ...charge, id: "a" });
        await right.insert(transactions).values({ ...charge, id: "z" });
        return { left, right, server, charge };
    }

    it.each(["note", "schedule", "note after handover"])(
        "keeps a %s edit without doubling either of the next two cycles",
        async (edit) => {
            const { left, right, server, charge } = await pair();
            const every = edit === "schedule" ? 2 : 1;
            const expectedCarrier = edit === "schedule" ? "z" : "a";
            if (edit === "note after handover") {
                await Effect.runPromise(backfillAllRecurring(left, new Date(2025, 2, 15, 18)));
            }
            await right
                .update(transactions)
                .set({ note: "mine", recurringCoefficient: every, updatedAt: new Date(2025, 1, 16) })
                .where(eqId("z"));
            for (const db of [left, right]) {
                await Effect.runPromise(drainOutbox(db, server.pushFn));
            }
            for (const db of [left, right]) {
                await Effect.runPromise(pullAndApply(db, server.pullFn));
                const rows = await db.select().from(transactions);
                expect(rows.find((row) => row.id === "z")).toMatchObject({ deletedAt: null, note: "mine" });
                expect(
                    rows.filter((row) => row.deletedAt === null && row.recurringType > 0).map((row) => row.id)
                ).toStrictEqual([
                    edit === "note after handover" ? occurrenceId("a", new Date(2025, 2, 15, 12)) : expectedCarrier,
                ]);
                for (const step of [1, 2]) {
                    await Effect.runPromise(backfillAllRecurring(db, new Date(2025, 1 + every * step, 15, 18)));
                }
                const live = (await db.select().from(transactions)).filter(
                    (row) => row.deletedAt === null && row.date > charge.date
                );
                expect(live.map((row) => row.date.getMonth()).sort()).toStrictEqual([1 + every, 1 + every * 2]);
            }
        }
    );

    it.each(["none", "purchase", "fee", "schedule"])(
        "keeps fees with their purchases after convergence (edited: %s)",
        async (edit) => {
            const { left, right, server, charge } = await pair();
            if (!charge.occurrencePeriod) {
                throw new Error("missing period");
            }
            for (const [db, id] of [
                [left, "a"],
                [right, "z"],
            ] as const) {
                await addTransaction(db, occurrenceFeeId(id), {
                    amount: 2,
                    feeForId: id,
                    date: charge.date,
                    updatedAt: charge.updatedAt,
                    note: "fee",
                    occurrencePeriod: feePeriod(charge.occurrencePeriod),
                });
                if (db === right && edit !== "none") {
                    await db
                        .update(transactions)
                        .set({
                            note: "mine",
                            updatedAt: new Date(2025, 1, 16),
                            ...(edit === "schedule" && { recurringCoefficient: 2 }),
                        })
                        .where(eqId(edit === "fee" ? occurrenceFeeId(id) : id));
                }
                await Effect.runPromise(drainOutbox(db, server.pushFn));
            }
            const incoming = [...server.rows.values()];
            const feesFirst = pages(
                incoming.filter((row) => row.fields.feeForId != null),
                incoming.filter((row) => row.fields.feeForId == null)
            );
            await Effect.runPromise(pullAndApply(left, edit === "fee" ? feesFirst : server.pullFn));
            const ids = edit === "none" ? ["a"] : ["a", "z"];
            const first = (await left.select().from(transactions)).filter((row) => row.deletedAt === null);
            expect(first.flatMap((row) => row.feeForId ?? []).sort()).toStrictEqual(ids);
            await Effect.runPromise(drainOutbox(left, server.pushFn));
            await Effect.runPromise(pullAndApply(right, server.pullFn));
            await Effect.runPromise(drainOutbox(right, server.pushFn));
            for (const db of [left, right, makeDb()]) {
                await Effect.runPromise(setSyncEnabled(db, true));
                await Effect.runPromise(pullAndApply(db, server.pullFn));
                const live = (await db.select().from(transactions)).filter((row) => row.deletedAt === null);
                expect(
                    live
                        .filter((row) => !row.feeForId)
                        .map((row) => row.id)
                        .sort()
                ).toStrictEqual(ids);
                expect(live.flatMap((row) => row.feeForId ?? []).sort()).toStrictEqual(ids);
                if (edit !== "none") {
                    expect(live.find((row) => row.note === "mine")?.id).toBe(
                        edit === "fee" ? occurrenceFeeId("z") : "z"
                    );
                }
                await expect(deletedTransactionsQuery(db)).resolves.toStrictEqual([]);
            }
        }
    );

    it("cascades a synthetic deletion to a lone fee and installments arriving on later pages", async () => {
        const { left, right, server, charge } = await pair();
        if (!charge.occurrencePeriod) {
            throw new Error("missing period");
        }
        await addTransaction(right, "fee", {
            feeForId: "z",
            date: charge.date,
            updatedAt: charge.updatedAt,
            occurrencePeriod: feePeriod(charge.occurrencePeriod),
        });
        await right.insert(accounts).values({
            id: "account",
            name: "card",
            currency: "USD",
            dateCreated: AT(1000),
            initialBalanceDate: AT(1000),
            updatedAt: AT(1000),
        });
        await right.insert(installmentPlans).values({
            id: "order",
            accountId: "account",
            transactionId: "z",
            dateCreated: AT(1000),
            updatedAt: AT(1000),
        });
        await right.insert(installments).values({
            id: "part",
            planId: "order",
            amount: 10,
            sequence: 1,
            dueDate: charge.date,
            updatedAt: AT(1000),
        });
        await Effect.runPromise(drainOutbox(right, server.pushFn));
        await Effect.runPromise(pullAndApply(left, pages(...[...server.rows.values()].map((row) => [row]))));
        const [loser] = await left.select().from(transactions).where(eqId("z"));
        expect(loser?.deletedAt).toBeInstanceOf(Date);
        const [fee] = await left.select().from(transactions).where(eqId("fee"));
        const [plan] = await left.select().from(installmentPlans);
        const [part] = await left.select().from(installments);
        expect([fee?.deletedAt, plan?.deletedAt, part?.deletedAt]).toStrictEqual(
            Array.from({ length: 3 }, () => loser?.deletedAt)
        );
        await expect(deletedTransactionsQuery(left)).resolves.toStrictEqual([]);
    });

    it("keeps a duplicate whose fee was added by hand", async () => {
        const { left, right, server, charge } = await pair();
        await addTransaction(right, "by-hand", {
            amount: 3,
            feeForId: "z",
            date: charge.date,
            updatedAt: charge.updatedAt,
        });
        for (const db of [left, right]) {
            await Effect.runPromise(drainOutbox(db, server.pushFn));
        }
        for (const db of [left, right, makeDb()]) {
            await Effect.runPromise(setSyncEnabled(db, true));
            await Effect.runPromise(pullAndApply(db, server.pullFn));
            const live = (await db.select().from(transactions)).filter((row) => row.deletedAt === null);
            expect(live.map((row) => row.id).sort()).toStrictEqual(["a", "by-hand", "z"]);
        }
    });

    it("brings back the installments a synthetic deletion took when a late tag keeps the purchase", async () => {
        const { left, right, server } = await pair();
        await right.insert(accounts).values({
            id: "account",
            name: "card",
            currency: "USD",
            dateCreated: AT(1000),
            initialBalanceDate: AT(1000),
            updatedAt: AT(1000),
        });
        await right.insert(installmentPlans).values({
            id: "order",
            accountId: "account",
            transactionId: "z",
            dateCreated: AT(1000),
            updatedAt: AT(1000),
        });
        await right.insert(tags).values({ id: "tag", name: "work", updatedAt: AT(1000) });
        await Effect.runPromise(tagsRepo.setTagsFor(right, "z", ["tag"]));
        await Effect.runPromise(drainOutbox(right, server.pushFn));
        const rows = [...server.rows.values()];
        await Effect.runPromise(pullAndApply(left, pages(rows.filter((row) => row.table !== "transactionTags"))));
        const late = await Effect.runPromise(
            pullAndApply(left, pages(rows.filter((row) => row.table === "transactionTags")))
        );
        const [kept] = await left.select().from(transactions).where(eqId("z"));
        const [plan] = await left.select().from(installmentPlans);
        expect([kept?.deletedAt, plan?.deletedAt]).toStrictEqual([null, null]);
        expect(late.tables).toContain("installmentPlans");
    });

    it("still drops the duplicate when its only tag was deleted on another device", async () => {
        const { left, right, server } = await pair();
        await right.insert(tags).values({ id: "tag", name: "work", updatedAt: AT(1000) });
        await Effect.runPromise(tagsRepo.setTagsFor(right, "z", ["tag"]));
        await Effect.runPromise(drainOutbox(right, server.pushFn));
        const rows = [...server.rows.values()];
        const link = (row: PulledRow) => row.table === "transactionTags";
        await left.insert(tags).values({ id: "tag", name: "work", deletedAt: AT(2000), updatedAt: AT(2000) });
        await Effect.runPromise(
            pullAndApply(
                left,
                pages(
                    rows.filter((row) => !link(row)),
                    rows.filter(link)
                )
            )
        );
        const live = (await left.select().from(transactions)).filter((row) => row.deletedAt === null);
        expect(live.map((row) => row.id)).toStrictEqual(["a"]);
    });

    it("keeps the purchase with its generated fee when a late tag lands on the fee", async () => {
        const { left, right, server, charge } = await pair();
        if (!charge.occurrencePeriod) {
            throw new Error("missing period");
        }
        await addTransaction(right, "fee", {
            feeForId: "z",
            date: charge.date,
            updatedAt: charge.updatedAt,
            occurrencePeriod: feePeriod(charge.occurrencePeriod),
        });
        await right.insert(tags).values({ id: "tag", name: "work", updatedAt: AT(1000) });
        await Effect.runPromise(tagsRepo.setTagsFor(right, "fee", ["tag"]));
        await Effect.runPromise(drainOutbox(right, server.pushFn));
        const rows = [...server.rows.values()];
        await Effect.runPromise(
            pullAndApply(
                left,
                pages(
                    rows.filter((row) => row.table !== "transactionTags"),
                    rows.filter((row) => row.table === "transactionTags")
                )
            )
        );
        const live = (await left.select().from(transactions)).filter((row) => row.deletedAt === null);
        expect(live.map((row) => row.id).sort()).toStrictEqual(["a", "fee", "z"]);
    });

    it("settles an offline schedule edit when the synthetic tombstone arrives a page before the winner", async () => {
        const { left, right, server } = await pair();
        await Effect.runPromise(drainOutbox(left, server.pushFn));
        await Effect.runPromise(drainOutbox(right, server.pushFn));
        await right
            .update(transactions)
            .set({ recurringCoefficient: 2, updatedAt: new Date(2025, 1, 16) })
            .where(eqId("z"));
        await Effect.runPromise(pullAndApply(left, server.pullFn));
        await Effect.runPromise(drainOutbox(left, server.pushFn));
        const loser = server.rows.get("transactions z");
        const winner = server.rows.get("transactions a");
        if (!loser || !winner) {
            throw new Error("missing charges");
        }
        expect(loser.deletedAt).toStrictEqual(expect.any(Number));
        await Effect.runPromise(pullAndApply(right, pages([loser], [winner])));
        const carriers = (await right.select().from(transactions)).filter(
            (row) => row.deletedAt === null && row.recurringType !== 0
        );
        expect(carriers.map((row) => [row.id, row.recurringCoefficient])).toStrictEqual([["z", 2]]);
    });

    it.each(["tag", "split", "attachment"])("preserves a %s added without editing the purchase row", async (kind) => {
        const { left, right, server } = await pair();
        if (kind === "tag") {
            await right.insert(tags).values({ id: "tag", name: "work", updatedAt: AT(1000) });
            await Effect.runPromise(tagsRepo.setTagsFor(right, "z", ["tag"]));
        } else if (kind === "split") {
            await Effect.runPromise(
                splitsRepo.writeSplit(
                    right,
                    "z",
                    10,
                    [
                        { amount: 4, categoryId: null },
                        { amount: 6, categoryId: null },
                    ],
                    2
                )
            );
        } else {
            await Effect.runPromise(
                attachmentsRepo.writeFor(right, "z", [{ id: null, imageUri: null, imageKey: "receipt", name: null }])
            );
        }
        for (const db of [left, right]) {
            await Effect.runPromise(drainOutbox(db, server.pushFn));
        }
        for (const db of [left, right]) {
            await Effect.runPromise(pullAndApply(db, server.pullFn));
            const [kept] = await db.select().from(transactions).where(eqId("z"));
            expect(kept).toMatchObject({ deletedAt: null, recurringType: RECURRING_TYPE.none });
        }
    });

    it("keeps an offline edit when a peer already tombstoned the unedited duplicate", async () => {
        const db = makeDb();
        const peer = makeDb();
        const server = makeServer();
        const period = "1000:1000:15|monthly/0/1/root";
        for (const device of [db, peer]) {
            await Effect.runPromise(setSyncEnabled(device, true));
            await addTransaction(device, "z", { note: "original", occurrencePeriod: period });
        }
        await db
            .update(transactions)
            .set({ note: "mine", updatedAt: AT(2000) })
            .where(eqId("z"));
        await Effect.runPromise(drainOutbox(peer, server.pushFn));
        const charge = server.rows.get("transactions z");
        if (!charge) {
            throw new Error("expected the original transaction");
        }
        await Effect.runPromise(applyPulledRows(peer, { cursor: 1, rows: [{ ...charge, localId: "a" }] }));
        await Effect.runPromise(drainOutbox(peer, server.pushFn));
        expect(server.rows.get("transactions z")?.deletedAt).toStrictEqual(expect.any(Number));
        await Effect.runPromise(pullAndApply(db, server.pullFn));
        await Effect.runPromise(drainOutbox(db, server.pushFn));
        expect(server.rows.get("transactions z")).toMatchObject({ deletedAt: null, fields: { note: "mine" } });
    });

    it("keeps a pending local edit when a legacy carrier and then its keyed copy arrive", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        const zone = Ledger.resolveLedgerZone("America/Caracas", null, true);
        const reader = vi.spyOn(Ledger, "ledgerZoneOf").mockReturnValue(Effect.succeed(zone));
        onTestFinished(() => reader.mockRestore());
        const { at } = zonedCalendar(zone);
        await addTransaction(db, "source", {
            date: at(2025, 0, 1, 1, 30),
            onceRecurring: true,
            recurringType: RECURRING_TYPE.monthly,
            recurringAnchorDay: 1,
        });
        await Effect.runPromise(backfillRecurring(db, "source", at(2025, 1, 1, 12)));
        const id = occurrenceId("source", at(2025, 1, 1, 1, 30));
        await db.update(transactions).set({ note: "pending" }).where(eqId(id));
        const [local] = await db.select().from(transactions).where(eqId(id));
        if (local == null) {
            throw new Error("expected monthly charge");
        }
        const date = new Date("2025-01-31T15:30:00Z");
        const peer = txRow(occurrenceId("source", date), 1, at(2025, 1, 2).getTime(), {
            fields: {
                date: date.getTime(),
                onceRecurring: true,
                recurringAnchorDay: 1,
                recurringType: RECURRING_TYPE.monthly,
                note: "peer edit",
            },
        });
        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [peer] }));
        await expect(db.select().from(transactions)).resolves.toHaveLength(3);
        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 2,
                rows: [
                    {
                        ...peer,
                        seq: 2,
                        fields: {
                            ...peer.fields,
                            date: at(2025, 1, 4).getTime(),
                            occurrencePeriod: local.occurrencePeriod,
                        },
                    },
                ],
            })
        );
        const rows = await db.select().from(transactions);
        expect(rows.filter((row) => row.deletedAt === null)).toHaveLength(3);
        expect(rows.find((row) => row.id === id)?.note).toBe("pending");
        expect(rows.find((row) => row.id === peer.localId)?.note).toBe("peer edit");
        expect((await db.select().from(outbox)).some((entry) => entry.localId === id)).toBe(true);
    });

    it("keeps April and July when a peer moves the same carrier by three months without changing its anchor", async () => {
        const server = makeServer();
        const original = makeDb();
        const moved = makeDb();
        for (const db of [original, moved]) {
            await Effect.runPromise(setSyncEnabled(db, true));
            await addTransaction(db, "root", {
                date: new Date(2025, 0, 15, 12),
                onceRecurring: true,
                recurringAnchorDay: 15,
                recurringType: RECURRING_TYPE.monthly,
            });
            await Effect.runPromise(backfillRecurring(db, "root", new Date(2025, 2, 15, 18)));
            const carrier = occurrenceId("root", new Date(2025, 2, 15, 12));
            if (db === moved) {
                await db
                    .update(transactions)
                    .set({ date: new Date(2025, 5, 15, 12) })
                    .where(eqId(carrier));
            }
            await Effect.runPromise(backfillRecurring(db, carrier, new Date(2025, db === moved ? 6 : 3, 15, 18)));
            await Effect.runPromise(drainOutbox(db, server.pushFn));
        }
        for (const db of [original, moved]) {
            await Effect.runPromise(pullAndApply(db, server.pullFn));
            const rows = await db.select().from(transactions);
            const live = rows.filter((row) => row.deletedAt === null && row.recurringType === RECURRING_TYPE.monthly);
            expect(live.map((row) => row.date.getMonth()).sort()).toStrictEqual([3, 6]);
        }
    });

    it("keeps consecutive daily charges distinct", async () => {
        const db = makeDb();
        await addTransaction(db, "daily", {
            date: new Date(2025, 0, 15, 1, 30),
            onceRecurring: true,
            recurringType: RECURRING_TYPE.daily,
        });
        await Effect.runPromise(backfillRecurring(db, "daily", new Date(2025, 0, 17, 12)));
        const rows = await db.select().from(transactions);
        expect(rows.filter((row) => row.id !== "daily")).toHaveLength(2);
    });

    // A key looser than rule plus period would merge these, and each is a charge the user owes.
    it.each([
        { scenario: "two rules with the same amount and day", peer: "other", anchor: 15, recreate: false },
        { scenario: "a rule whose day moved mid-period", peer: "root", anchor: 25, recreate: false },
        { scenario: "a deleted and recreated rule", peer: "recreated", anchor: 15, recreate: true },
    ])("keeps both charges from $scenario once every device syncs", async ({ peer, anchor, recreate }) => {
        const server = makeServer();
        const left = makeDb();
        const right = makeDb();
        const sides = [
            { db: left, root: "root", anchor: 15 },
            { db: right, root: peer, anchor },
        ];
        for (const side of sides) {
            await Effect.runPromise(setSyncEnabled(side.db, true));
            await addTransaction(side.db, side.root, {
                date: new Date(2025, 0, side.anchor, 12),
                note: "rent",
                onceRecurring: true,
                recurringAnchorDay: side.anchor,
                recurringType: RECURRING_TYPE.monthly,
                updatedAt: new Date(2025, 1, 10),
            });
            await Effect.runPromise(backfillRecurring(side.db, side.root, new Date(2025, 1, side.anchor, 13)));
        }
        if (recreate) {
            await addTransaction(right, "root", {
                date: new Date(2025, 0, 15, 12),
                deletedAt: new Date(2025, 1, 12),
                recurringAnchorDay: 15,
                recurringType: RECURRING_TYPE.monthly,
                updatedAt: new Date(2025, 1, 12),
            });
        }
        const charges = async (db: Database) =>
            (await db.select().from(transactions))
                .filter((row) => row.deletedAt === null && row.date.getMonth() === 1)
                .map((row) => row.id)
                .sort();
        const minted = [...(await charges(left)), ...(await charges(right))].sort();
        expect(minted).toHaveLength(2);
        for (const db of [left, right]) {
            await Effect.runPromise(drainOutbox(db, server.pushFn));
        }
        const fresh = makeDb();
        await Effect.runPromise(setSyncEnabled(fresh, true));
        for (const db of [left, right, fresh]) {
            await Effect.runPromise(pullAndApply(db, server.pullFn));
            await expect(charges(db)).resolves.toStrictEqual(minted);
        }
    });
});

describe("applyPulledRows", () => {
    let db: Database;
    beforeEach(() => {
        db = makeDb();
    });

    it("uses home days even when an old build mirrors a new device zone", async () => {
        await Effect.runPromise(Meta.set(db, "homeTimeZone", "America/Caracas"));
        const row = txRow("foreign", 2, 42, { fields: { day: 123, month: 456 } });
        await Effect.runPromise(
            applyPulledRows(db, { cursor: 2, rows: [metaRow("timeZone", 1, 41, "Europe/Madrid"), row] })
        );
        expect(Meta.getSync(db, "timeZone")).toBe("Europe/Madrid");
        await expect(db.select().from(transactions)).resolves.toMatchObject([
            { day: new Date("1969-12-31T04:00:00Z"), month: new Date("1969-12-01T04:00:00Z") },
        ]);
    });

    it("re-files a row received between two home switches before the watcher wakes", async () => {
        storeMetaText(db, "homeTimeZone", "America/Caracas");
        await Effect.runPromise(Meta.set(db, "dayZone", "America/Caracas"));
        await Effect.runPromise(setSyncEnabled(db, true));
        const date = Date.parse("2024-04-01T01:30:00Z");
        await Effect.runPromise(
            pullAndApply(
                db,
                pages(
                    [metaRow("homeTimeZone", 1, 1, "Europe/Madrid")],
                    [txRow("late", 2, 2, { fields: { date } })],
                    [metaRow("homeTimeZone", 3, 3, "America/Caracas")]
                )
            )
        );
        await expect(Effect.runPromise(refileDays(db, null))).resolves.toMatchObject({ changed: 1 });
        await expect(db.select().from(transactions)).resolves.toMatchObject([
            { day: new Date("2024-03-31T04:00:00Z"), month: new Date("2024-03-01T04:00:00Z") },
        ]);
        await expect(db.select().from(outbox)).resolves.toStrictEqual([]);
    });

    it("files both an entry and a transfer by their instants under the receiving ledger's calendar", async () => {
        const source = makeDb();
        const server = makeServer();
        await Effect.runPromise(Meta.set(db, "timeZone", "America/Caracas"));
        for (const device of [source, db]) {
            await Effect.runPromise(setSyncEnabled(device, true));
        }
        await splitDinner(source);
        await Effect.runPromise(drainOutbox(source, server.pushFn));
        await Effect.runPromise(pullAndApply(db, server.pullFn));
        const { day, month } = zonedCalendar(await Effect.runPromise(Ledger.ledgerZoneOf(db))).calendar(AT(1000));
        await expect(db.select().from(transactions)).resolves.toMatchObject([{ day, month }]);
        await expect(db.select().from(transfers)).resolves.toMatchObject([{ day, month }]);
        await expect(db.select().from(outbox)).resolves.toStrictEqual([]);
    });

    it("takes an amount the server accepted beyond drizzle's default number range", async () => {
        const huge = 4_111_111_111_111_111;
        await Effect.runPromise(
            applyPulledRows(db, { cursor: 1, rows: [txRow("card", 1, 5000, { fields: { amount: huge } })] })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.amount).toBe(huge);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(1);
    });

    it("refuses a page holding a value its column cannot take, writing none of it", async () => {
        const transactional = transactionalDatabase();
        await Effect.runPromise(Meta.set(transactional, "syncEnabled", true));
        const failure = await Effect.runPromise(
            Effect.flip(
                applyPulledRows(transactional, {
                    cursor: 2,
                    rows: [txRow("good", 1, 5000), txRow("bad", 2, 5000, { fields: { amount: "ten" } })],
                })
            )
        );

        expect(failure).toMatchObject({ stage: "write" });
        await expect(transactional.select().from(transactions)).resolves.toStrictEqual([]);
        await expect(Effect.runPromise(getSyncCursor(transactional))).resolves.toBe(0);
    });

    it("commits the whole apply inside one real transaction", async () => {
        const transactional = transactionalDatabase();
        await Effect.runPromise(Meta.set(transactional, "syncEnabled", true));
        await transactional.insert(transactions).values({
            amount: 1,
            date: new Date(1),
            day: new Date(1),
            id: "remote",
            income: false,
            month: new Date(1),
            updatedAt: new Date(1000),
        });

        const result = await Effect.runPromise(
            applyPulledRows(transactional, {
                cursor: 9,
                rows: [txRow("remote", 1, 5000, { fields: { amount: 7.5 } })],
            })
        );

        const [row] = await transactional.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(result.applied).toBe(1);
        expect(row.amount).toBe(7.5);
        await expect(Effect.runPromise(getSyncCursor(transactional))).resolves.toBe(9);
        await expect(Effect.runPromise(outboxPendingCount(transactional))).resolves.toBe(0);
    });

    it("round-trips dates and nulls", async () => {
        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [
                    txRow("remote", 1, 5000, {
                        fields: { date: 111, day: 222, month: 333, recurringEndDate: null },
                    }),
                ],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.date.getTime()).toBe(111);
        expect(row.day.getTime()).toBe(222);
        expect(row.month.getTime()).toBe(333);
        expect(row.recurringEndDate).toBeNull();
        expect(row.deletedAt).toBeNull();
    });

    it("keeps a newer local row and does not clear its queue entry", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1", { note: "mine", updatedAt: AT(9000) });

        const result = await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [txRow("t1", 1, 1000, { fields: { note: "theirs" } })],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(result.applied).toBe(0);
        expect(row.note).toBe("mine");
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    it("r1 — a local tombstone is not resurrected by a newer incoming edit", async () => {
        await addTransaction(db, "t1", {
            deletedAt: AT(1000),
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [txRow("t1", 1, 9000, { fields: { note: "back" } })],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.deletedAt?.getTime()).toBe(1000);
        expect(row.note).not.toBe("back");
    });

    it("drops the downloaded image only when a peer replaces or removes its key", async () => {
        const imageKey = "merchants/old.com";
        const imageUri = "file:///photos/logo.old.com.123.jpg";
        const picked = "file:///photos/picked.jpg";
        for (const id of ["changed", "removed", "same", "picked"]) {
            await addTransaction(db, id, { imageKey, imageUri: id === "picked" ? picked : imageUri });
        }

        const replacement = "merchants/new.com";
        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 4,
                rows: [
                    txRow("changed", 1, 9000, { fields: { imageKey: replacement } }),
                    txRow("removed", 2, 9000, { fields: { imageKey: null } }),
                    txRow("same", 3, 9000, { fields: { imageKey, note: "Updated" } }),
                    txRow("picked", 4, 9000, { fields: { imageKey: replacement } }),
                ],
            })
        );

        const rows = await db.select().from(transactions);
        expect(Object.fromEntries(rows.map((row) => [row.id, row.imageUri]))).toStrictEqual({
            changed: null,
            picked,
            removed: null,
            same: imageUri,
        });
    });

    it("forgets a legacy photo's file when a peer erases it, but not when a peer deletes it", async () => {
        await addTransaction(db, "t1");
        const imageUri = "file:///photos/old.jpg";
        const imageKey = "transaction-photos/user-1/old.jpg";
        await db.insert(transactionPhotos).values(
            ["erased", "deleted"].map((id) => ({
                id,
                imageKey,
                imageUri,
                transactionId: "t1",
                updatedAt: new Date(1000),
            }))
        );
        const pulled = (localId: string, seq: number, key: string | null): PulledRow => ({
            deletedAt: 9000,
            deviceId: "device-b",
            fields: { imageColor: null, imageKey: key, sortOrder: 0, transactionId: "t1" },
            localId,
            restoredAt: null,
            seq,
            table: "transactionPhotos",
            updatedAt: 9000,
        });

        await Effect.runPromise(
            applyPulledRows(db, { cursor: 2, rows: [pulled("erased", 1, null), pulled("deleted", 2, imageKey)] })
        );

        const rows = await db.select().from(transactionPhotos);
        expect(Object.fromEntries(rows.map((row) => [row.id, row.imageUri]))).toStrictEqual({
            deleted: imageUri,
            erased: null,
        });
    });

    it("clears the local notice when a peer retires the schedule", async () => {
        await addTransaction(db, "t1", {
            onceRecurring: true,
            recurringType: 3,
            reminderLeadDays: 3,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [
                    txRow("t1", 1, 9000, {
                        fields: { onceRecurring: true, recurringType: 0 },
                    }),
                ],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.reminderLeadDays).toBeNull();
    });

    it("moves the local notice to the successor a peer creates, but not over its own", async () => {
        const freshLanding = AT(2_000_000);
        const keptLanding = AT(3_000_000);
        const freshSuccessor = occurrenceId("fresh", freshLanding);
        const keptSuccessor = occurrenceId("kept", keptLanding);
        await addTransaction(db, "fresh", {
            onceRecurring: true,
            recurringType: 3,
            reminderLeadDays: -1,
            updatedAt: AT(1000),
        });
        await addTransaction(db, "kept", {
            onceRecurring: true,
            recurringType: 3,
            reminderLeadDays: 3,
            updatedAt: AT(1000),
        });
        await addTransaction(db, keptSuccessor, {
            date: keptLanding,
            day: keptLanding,
            month: keptLanding,
            onceRecurring: true,
            recurringType: 3,
            reminderLeadDays: 2,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [
                    txRow("fresh", 1, 9000, { fields: { onceRecurring: true, recurringType: 0 } }),
                    txRow(freshSuccessor, 2, 9000, {
                        fields: {
                            date: freshLanding.getTime(),
                            day: freshLanding.getTime(),
                            month: freshLanding.getTime(),
                            onceRecurring: true,
                            recurringType: 3,
                        },
                    }),
                    txRow("kept", 3, 9000, { fields: { onceRecurring: true, recurringType: 0 } }),
                    txRow(keptSuccessor, 4, 9000, {
                        fields: {
                            date: keptLanding.getTime(),
                            day: keptLanding.getTime(),
                            month: keptLanding.getTime(),
                            onceRecurring: true,
                            recurringType: 3,
                        },
                    }),
                ],
            })
        );

        const [fresh] = await db.select().from(transactions).where(eqId(freshSuccessor));
        const [kept] = await db.select().from(transactions).where(eqId(keptSuccessor));
        expect(fresh?.reminderLeadDays).toBe(-1);
        expect(kept?.reminderLeadDays).toBe(2);
    });

    it("clears the local notice when a peer deletes the row", async () => {
        await addTransaction(db, "t1", {
            onceRecurring: true,
            recurringType: 3,
            reminderLeadDays: 3,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [txRow("t1", 1, 9000, { deletedAt: 9000 })],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.reminderLeadDays).toBeNull();
    });

    it("keeps the local notice when a peer edits the live carrier", async () => {
        await addTransaction(db, "t1", {
            onceRecurring: true,
            recurringType: 3,
            reminderLeadDays: 3,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [
                    txRow("t1", 1, 9000, {
                        fields: { note: "theirs", onceRecurring: true, recurringType: 3 },
                    }),
                ],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.note).toBe("theirs");
        expect(row.reminderLeadDays).toBe(3);
    });

    it("keeps an unsent local edit on an exact updatedAt tie", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1", { note: "mine", updatedAt: AT(5000) });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [txRow("t1", 1, 5000, { fields: { note: "theirs" } })],
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.note).toBe("mine");
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    // Shrunk from sync-convergence.property.test.ts: the push that follows loses on deviceId and clears the queue, so
    // a cursor past the peer's row would leave this device on its own edit for good.
    it("reads a tie it kept for an unsent edit again after the push, across later pages", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1", { note: "mine", updatedAt: AT(5000) });
        const served = () => pages([txRow("t1", 1, 5000, { fields: { note: "theirs" } })], [txRow("t2", 2, 5000)]);

        await Effect.runPromise(pullAndApply(db, served()));
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(0);

        await db.delete(outbox);
        await Effect.runPromise(pullAndApply(db, served()));

        await expect(
            db.select({ note: transactions.note }).from(transactions).where(eqId("t1"))
        ).resolves.toStrictEqual([{ note: "theirs" }]);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(2);
    });

    it("applies a page whose transaction precedes the category it references", async () => {
        const category: PulledRow = {
            deletedAt: null,
            deviceId: "device-b",
            fields: {
                color: "#FFFFFF",
                dateCreated: null,
                emoji: null,
                icon: null,
                income: false,
                name: "Bills",
                parentId: null,
                sortOrder: 0,
            },
            localId: "c1",
            seq: 2,
            table: "categories",
            updatedAt: 6000,
        };

        const result = await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 2,
                rows: [txRow("t1", 1, 5000, { fields: { categoryId: "c1" } }), category],
            })
        );

        expect(result.applied).toBe(2);
        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.categoryId).toBe("c1");
    });

    it("tombstones a split loan with its entry's stamp, once, and queues it", async () => {
        await splitDinner(db);
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.delete(outbox);

        await Effect.runPromise(pullAndApply(db, pages([txRow("dinner", 1, 3000, { deletedAt: 3000 })])));

        const [loan] = await db.select().from(transfers).where(eq(transfers.id, "loan"));
        expect(loan?.deletedAt?.getTime()).toBe(3000);
        expect(loan?.updatedAt.getTime()).toBeGreaterThan(3000);
        await expect(
            db.select({ localId: outbox.localId, tableName: outbox.tableName }).from(outbox)
        ).resolves.toStrictEqual([{ localId: "loan", tableName: "transfers" }]);

        await db.delete(outbox);
        await Effect.runPromise(pullAndApply(db, pages([txRow("dinner", 1, 3000, { deletedAt: 3000 })])));

        await expect(db.select().from(outbox)).resolves.toStrictEqual([]);
    });

    it("moves a split loan to its entry's new date without repricing it, once", async () => {
        await splitDinner(db);
        await db.update(transfers).set({ fromCurrency: "GBP", toCurrency: "GBP" });
        await db.insert(accounts).values({
            currency: "EUR",
            dateCreated: AT(1000),
            id: "e",
            initialBalanceDate: AT(1000),
            name: "E",
            updatedAt: AT(1000),
        });
        await db.insert(transfers).values({
            date: AT(1000),
            dateCreated: AT(1000),
            day: AT(1000),
            exchangeRate: 0.92,
            exchangeRateType: "official",
            fromAccountId: "a",
            fromAmount: 30,
            fromAmountUsd: 25,
            fromCurrency: "GBP",
            id: "loan-eur",
            month: AT(1000),
            splitForId: "dinner",
            toAccountId: "e",
            toAmount: 27.6,
            toAmountUsd: 30,
            toCurrency: "EUR",
            updatedAt: AT(1000),
        });
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.delete(outbox);
        const moved = txRow("dinner", 1, 3000, {
            fields: {
                amountUsd: 12.5,
                currency: "GBP",
                date: 9000,
                day: 9000,
                exchangeRate: 0.8,
                exchangeRateType: "official",
                month: 9000,
            },
        });

        await Effect.runPromise(pullAndApply(db, pages([moved])));

        const byId = new Map((await db.select().from(transfers)).map((row) => [row.id, row]));
        const loan = byId.get("loan");
        const eur = byId.get("loan-eur");
        if (loan === undefined || eur === undefined) {
            throw new Error("expected both loans");
        }
        expect(loan.date.getTime()).toBe(9000);
        expect(loan.day.getTime()).toBe(9000);
        expect(loan.month.getTime()).toBe(9000);
        expect(loan.updatedAt.getTime()).toBe(1001);
        expect([loan.fromAmount, loan.toAmount, loan.fromAmountUsd, loan.toAmountUsd]).toStrictEqual([40, 40, 50, 50]);

        expect(eur.date.getTime()).toBe(9000);
        expect(eur.updatedAt.getTime()).toBe(1001);
        expect(eur.fromAmountUsd).toBe(37.5);
        expect([eur.toAmount, eur.toAmountUsd, eur.exchangeRate]).toStrictEqual([27.6, 30, 0.92]);

        await expect(
            db.select({ localId: outbox.localId, tableName: outbox.tableName }).from(outbox).orderBy(outbox.localId)
        ).resolves.toStrictEqual([
            { localId: "loan", tableName: "transfers" },
            { localId: "loan-eur", tableName: "transfers" },
        ]);

        await db.delete(outbox);
        await Effect.runPromise(pullAndApply(db, pages([moved])));

        await expect(db.select().from(outbox)).resolves.toStrictEqual([]);
    });

    it("keeps a restored split loan that arrives a page before its restored entry", async () => {
        await splitDinner(db);
        await db.update(transactions).set({ deletedAt: AT(3000) });
        await db.update(transfers).set({ deletedAt: AT(3000) });
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.delete(outbox);
        const restored = { deletedAt: null, deviceId: "device-b", restoredAt: 4000, updatedAt: 4000 };

        await Effect.runPromise(
            pullAndApply(
                db,
                pages(
                    [
                        {
                            ...restored,
                            fields: {
                                date: 1000,
                                dateCreated: 1000,
                                day: 1000,
                                fromAccountId: "a",
                                fromAmount: 40,
                                fromCurrency: "USD",
                                month: 1000,
                                note: "Dinner",
                                splitForId: "dinner",
                                toAccountId: "b",
                                toAmount: 40,
                                toCurrency: "USD",
                            },
                            localId: "loan",
                            seq: 1,
                            table: "transfers",
                        },
                    ],
                    [txRow("dinner", 2, 4000, { restoredAt: 4000 })]
                )
            )
        );

        await expect(db.select({ deletedAt: transfers.deletedAt }).from(transfers)).resolves.toStrictEqual([
            { deletedAt: null },
        ]);
        await expect(db.select().from(outbox)).resolves.toStrictEqual([]);
    });

    it("keeps a newer unsent local setting when an older version arrives", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(Meta.set(db, "currency", "GBP"));

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [metaRow("currency", 1, 9000, "JPY")],
            })
        );

        await expect(Effect.runPromise(Meta.get(db, "currency"))).resolves.toBe("GBP");
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    it("takes a newer setting even when a local edit is queued", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(Meta.set(db, "currency", "GBP"));

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [metaRow("currency", 1, Date.now() + 1, "JPY")],
            })
        );

        await expect(Effect.runPromise(Meta.get(db, "currency"))).resolves.toBe("JPY");
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });

    it("ignores an incoming meta key the allow-list no longer names", async () => {
        await Effect.runPromise(Meta.set(db, "numberEntryType", 1));

        const result = await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [metaRow("numberEntryType", 1, 9000, "2")],
            })
        );

        await expect(Effect.runPromise(Meta.get(db, "numberEntryType"))).resolves.toBe(1);
        expect(result.tables).toStrictEqual([]);
    });

    it("skips an incoming meta value its key's schema rejects and applies the rows beside it", async () => {
        storeMetaText(db, "firstDayOfMonth", "15");

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 3,
                rows: [
                    metaRow("currency", 1, 9000, "JPY"),
                    metaRow("firstDayOfMonth", 2, 9000, "the first"),
                    txRow("t1", 3, 9000),
                ],
            })
        );

        await expect(Effect.runPromise(Meta.get(db, "firstDayOfMonth"))).resolves.toBe(15);
        await expect(Effect.runPromise(Meta.get(db, "currency"))).resolves.toBe("JPY");
        await expect(db.select({ id: transactions.id }).from(transactions)).resolves.toStrictEqual([{ id: "t1" }]);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(3);
    });

    it("reports the tables it wrote so the caller can invalidate them", async () => {
        const result = await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 2,
                rows: [
                    txRow("t1", 1, 5000),
                    {
                        deletedAt: null,
                        deviceId: "device-b",
                        fields: { value: "JPY" },
                        localId: "currency",
                        seq: 2,
                        table: "appMeta",
                        updatedAt: 5000,
                    },
                ],
            })
        );

        expect(result.tables.sort((a, b) => a.localeCompare(b))).toStrictEqual(["appMeta", "transactions"]);
    });
});

describe("the echo of this device's own push", () => {
    let db: Database;
    let server: ReturnType<typeof makeServer>;
    beforeEach(async () => {
        db = makeDb();
        server = makeServer();
        await Effect.runPromise(setSyncEnabled(db, true));
    });

    async function pushAndEcho() {
        await Effect.runPromise(drainOutbox(db, server.pushFn));
        return await server.pull({ cursor: await Effect.runPromise(getSyncCursor(db)), limit: 100 });
    }

    const totalChanges = async () => (await db.all<{ n: number }>(sql`SELECT total_changes() AS n`))[0]?.n;

    it("writes nothing but the cursor when every row comes back as it left", async () => {
        await addTransaction(db, "t1", { amountUsd: 0.1 + 0.2, onceRecurring: true, recurringEndDate: AT(4321) });
        await Effect.runPromise(Meta.set(db, "currency", "JPY"));
        const echo = await pushAndEcho();
        const before = await totalChanges();

        const result = await Effect.runPromise(applyPulledRows(db, echo));

        expect(result.applied).toBe(0);
        expect(result.tables).toStrictEqual([]);
        await expect(totalChanges()).resolves.toBe((before ?? 0) + 1);
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });

    it("still writes a row that differs in a single field", async () => {
        await addTransaction(db, "t1", { note: "mine" });
        const { cursor, rows } = await pushAndEcho();

        const result = await Effect.runPromise(
            applyPulledRows(db, {
                cursor,
                rows: rows.map((row) => ({ ...row, fields: { ...row.fields, note: "theirs" } })),
            })
        );

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(result.tables).toStrictEqual(["transactions"]);
        expect(row.note).toBe("theirs");
    });

    it("keeps a goal's unconvertible start null rather than defaulting it", async () => {
        await db.insert(accounts).values({
            currency: "VES",
            dateCreated: AT(1000),
            id: "acct-1",
            initialBalance: 0,
            initialBalanceDate: AT(1000),
            name: "Savings",
            updatedAt: AT(1000),
        });
        await db.insert(savingsGoals).values({
            accountId: "acct-1",
            currency: "VES",
            dateCreated: AT(1000),
            id: "goal-1",
            name: "Moto",
            startAmount: 500,
            startAmountUsd: null,
            targetAmount: 5000,
            targetAmountUsd: 100,
            targetDate: AT(9000),
            updatedAt: AT(1000),
        });

        const result = await Effect.runPromise(applyPulledRows(db, await pushAndEcho()));

        const [goal] = await db.select().from(savingsGoals);
        if (goal === undefined) {
            throw new Error("expected goal");
        }
        expect(goal.startAmountUsd).toBeNull();
        expect(result.tables).toStrictEqual([]);
    });

    it("still clears the notice on an echoed row with no live schedule", async () => {
        await addTransaction(db, "t1", { recurringType: 0, reminderLeadDays: 3 });

        const result = await Effect.runPromise(applyPulledRows(db, await pushAndEcho()));

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(result.tables).toStrictEqual(["transactions"]);
        expect(row.reminderLeadDays).toBeNull();
    });
});

async function seedTagPair(db: Database): Promise<void> {
    await addTransaction(db, "t1");
    await db.insert(tags).values({ id: "g1", name: "coffee", sortOrder: 0, updatedAt: AT(1) });
}

function tagLinkRow(localId: string, updatedAt: number): PulledRow {
    return {
        deletedAt: null,
        deviceId: "device-b",
        fields: { tagId: "g1", transactionId: "t1" },
        localId,
        seq: 1,
        table: "transactionTags",
        updatedAt,
    };
}

function budgetRow(localId: string, seq: number, updatedAt: number, categoryId: string | null): PulledRow {
    return {
        deletedAt: null,
        deviceId: "device-b",
        fields: {
            amount: 100,
            amountUsd: 100,
            categoryId,
            currency: "USD",
            dateCreated: null,
            green: false,
            name: null,
            rollover: false,
            startDate: null,
            type: 0,
        },
        localId,
        seq,
        table: "budgets",
        updatedAt,
    };
}

describe("r3 — invariants Convex cannot hold", () => {
    let db: Database;
    beforeEach(() => {
        db = makeDb();
    });

    it("keeps one live budget per category when the incoming row wins", async () => {
        await db.insert(categories).values({ id: "c1", updatedAt: AT(1) });
        await db.insert(budgets).values({
            amount: 50,
            categoryId: "c1",
            id: "local",
            type: 0,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [budgetRow("remote", 1, 9000, "c1")],
            })
        );

        const rows = await db.select().from(budgets);
        const live = rows.filter((row) => row.deletedAt === null);
        expect(live).toHaveLength(1);
        const [firstLive] = live;
        if (firstLive === undefined) {
            throw new Error("expected a live budget");
        }
        expect(firstLive.id).toBe("remote");
        const loser = rows.find((row) => row.id === "local");
        expect(loser?.deletedAt).not.toBeNull();
        expect(loser?.categoryId).toBeNull();
    });

    it("tombstones the incoming budget when the local one wins", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.insert(categories).values({ id: "c1", updatedAt: AT(1) });
        await db.insert(budgets).values({
            amount: 50,
            categoryId: "c1",
            id: "local",
            type: 0,
            updatedAt: AT(9000),
        });
        await db.delete(outbox);

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [budgetRow("remote", 1, 1000, "c1")],
            })
        );

        const rows = await db.select().from(budgets);
        const live = rows.filter((row) => row.deletedAt === null);
        expect(live).toHaveLength(1);
        const [firstLive] = live;
        if (firstLive === undefined) {
            throw new Error("expected a live budget");
        }
        expect(firstLive.id).toBe("local");
        expect(rows.find((row) => row.id === "remote")?.categoryId).toBeNull();
        expect((await db.select().from(outbox)).map((row) => row.localId)).toStrictEqual(["remote"]);
    });

    it("queues the tombstone it writes so the other device converges", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.insert(categories).values({ id: "c1", updatedAt: AT(1) });
        await db.insert(budgets).values({
            amount: 50,
            categoryId: "c1",
            id: "local",
            type: 0,
            updatedAt: AT(1000),
        });
        await db.delete(outbox);

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [budgetRow("remote", 1, 9000, "c1")],
            })
        );

        const queued = await db.select().from(outbox);
        expect(queued.map((row) => row.localId)).toStrictEqual(["local"]);
    });

    it("picks the same survivor on both devices when updatedAt ties", async () => {
        const seed = async (database: Database, mine: string, theirs: string) => {
            await database.insert(categories).values({ id: "c1", updatedAt: AT(1) });
            await database.insert(budgets).values({
                amount: 50,
                categoryId: "c1",
                id: mine,
                type: 0,
                updatedAt: AT(5000),
            });
            await Effect.runPromise(
                applyPulledRows(database, {
                    cursor: 1,
                    rows: [budgetRow(theirs, 1, 5000, "c1")],
                })
            );
            const rows = await database.select().from(budgets);
            return rows.filter((row) => row.deletedAt === null).map((row) => row.id);
        };

        const first = makeDb();
        const second = makeDb();

        await expect(seed(first, "aaa", "zzz")).resolves.toStrictEqual(["zzz"]);
        await expect(seed(second, "zzz", "aaa")).resolves.toStrictEqual(["zzz"]);
    });

    it("keeps one live tag link per pair when the incoming row wins", async () => {
        await seedTagPair(db);
        await db.insert(transactionTags).values({ id: "local", tagId: "g1", transactionId: "t1", updatedAt: AT(1000) });

        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [tagLinkRow("remote", 9000)] }));

        const rows = await db.select().from(transactionTags);
        const live = rows.filter((row) => row.deletedAt === null);
        expect(live.map((row) => row.id)).toStrictEqual(["remote"]);
        expect(rows.find((row) => row.id === "local")?.deletedAt).not.toBeNull();
    });

    it("tombstones the incoming tag link when the local one wins, and keeps it queued", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await seedTagPair(db);
        await db.insert(transactionTags).values({ id: "local", tagId: "g1", transactionId: "t1", updatedAt: AT(9000) });
        await db.delete(outbox);

        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [tagLinkRow("remote", 1000)] }));

        const rows = await db.select().from(transactionTags);
        expect(rows.filter((row) => row.deletedAt === null).map((row) => row.id)).toStrictEqual(["local"]);
        expect(rows.find((row) => row.id === "remote")?.deletedAt).not.toBeNull();
        expect((await db.select().from(outbox)).map((row) => row.localId)).toStrictEqual(["remote"]);
    });

    it("leaves two budgets on different categories alone", async () => {
        await db.insert(categories).values([
            { id: "c1", updatedAt: AT(1) },
            { id: "c2", updatedAt: AT(1) },
        ]);
        await db.insert(budgets).values({
            amount: 50,
            categoryId: "c1",
            id: "local",
            type: 0,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [budgetRow("remote", 1, 9000, "c2")],
            })
        );

        const live = (await db.select().from(budgets)).filter((row) => row.deletedAt === null);
        expect(live).toHaveLength(2);
    });

    it("collapses two live overall budgets to one", async () => {
        await db.insert(mainBudget).values({
            amount: 50,
            id: "local",
            type: 0,
            updatedAt: AT(1000),
        });

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [
                    {
                        deletedAt: null,
                        deviceId: "device-b",
                        fields: {
                            amount: 100,
                            amountUsd: 100,
                            currency: "USD",
                            dateCreated: null,
                            green: false,
                            name: null,
                            rollover: false,
                            startDate: null,
                            type: 0,
                        },
                        localId: "remote",
                        seq: 1,
                        table: "mainBudget",
                        updatedAt: 9000,
                    },
                ],
            })
        );

        const live = (await db.select().from(mainBudget)).filter((row) => row.deletedAt === null);
        expect(live).toHaveLength(1);
        const [firstLive] = live;
        if (firstLive === undefined) {
            throw new Error("expected a live budget");
        }
        expect(firstLive.id).toBe("remote");
    });
});

describe("a pulled page that outgrows the queue lookup's chunk", () => {
    it("still defers to an unsent local edit queued beyond the first chunk", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1", { note: "mine", updatedAt: AT(5000) });

        // Last in the page, so its id falls past the 300-id cut the outbox lookup shares with `rowsById`.
        const fillers = Array.from({ length: ID_CHUNK + 9 }, (_, index) => txRow(`fill-${index}`, index + 1, 5000));
        const page = {
            cursor: ID_CHUNK + 10,
            rows: [...fillers, txRow("t1", ID_CHUNK + 10, 5000, { fields: { note: "theirs" } })],
        };

        const result = await Effect.runPromise(applyPulledRows(db, page));

        expect(result.applied).toBe(ID_CHUNK + 9);
        const [row] = await db.select().from(transactions).where(eqId("t1"));
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.note).toBe("mine");
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });
});

describe("two devices against one account", () => {
    it("files scrubbed entries and transfers the same way on the erasing device and its peer", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        for (const db of [alpha, beta]) {
            await Effect.runPromise(Meta.set(db, "homeTimeZone", "America/Caracas"));
            await Effect.runPromise(setSyncEnabled(db, true));
        }
        await splitDinner(alpha);
        await Effect.runPromise(eraseLedger(alpha, "transactions"));
        await Effect.runPromise(drainOutbox(alpha, server.pushFn));
        await Effect.runPromise(pullAndApply(beta, server.pullFn));

        const date = AT(0);
        const { day, month } = zonedCalendar(await Effect.runPromise(Ledger.ledgerZoneOf(alpha))).calendar(date);
        for (const db of [alpha, beta]) {
            await expect(db.select().from(transactions)).resolves.toMatchObject([{ date, day, month }]);
            await expect(db.select().from(transfers)).resolves.toMatchObject([{ date, day, month }]);
        }
    });

    it("converges when an offline entry races a home switch across a month boundary", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        const date = new Date("2024-04-01T01:30:00Z");
        const writes = watchable<string>();
        for (const db of [alpha, beta]) {
            await Effect.runPromise(Meta.set(db, "timeZone", "America/Caracas"));
            const fiber = Effect.runFork(watchLedgerDays(db, writes.watch));
            onTestFinished(() => Effect.runPromise(Fiber.interrupt(fiber)));
            await vi.waitFor(() => expect(Meta.getSync(db, "dayZone")).toBe("America/Caracas"));
            await Effect.runPromise(setSyncEnabled(db, true));
        }
        const { day, month } = zonedCalendar(await Effect.runPromise(Ledger.ledgerZoneOf(alpha))).calendar(date);
        await addTransaction(alpha, "late", { date, day, month });
        await Effect.runPromise(Meta.set(beta, "homeTimeZone", "Europe/Madrid"));
        writes.emit("appMeta");
        await vi.waitFor(() => expect(Meta.getSync(beta, "dayZone")).toBe("Europe/Madrid"));

        await Effect.runPromise(drainOutbox(alpha, server.pushFn));
        await Effect.runPromise(drainOutbox(beta, server.pushFn));
        await Effect.runPromise(pullAndApply(alpha, server.pullFn));
        await Effect.runPromise(pullAndApply(beta, server.pullFn));
        writes.emit("appMeta");
        await vi.waitFor(() => expect(Meta.getSync(alpha, "dayZone")).toBe("Europe/Madrid"));

        const expected = zonedCalendar(Ledger.resolveLedgerZone("Europe/Madrid", null, true)).calendar(date);
        for (const db of [alpha, beta]) {
            await expect(db.select().from(transactions)).resolves.toMatchObject([
                { day: expected.day, month: expected.month },
            ]);
            await expect(db.select().from(outbox)).resolves.toStrictEqual([]);
        }
    });

    it("applies a re-emitted pending-custom winner after its original sequence was consumed", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [metaRow("currency", 1, 50, "VES")] }));
        await addTransaction(db, "t1", {
            amountUsd: 2.5,
            currency: "VES",
            exchangeRate: 40,
            exchangeRateType: "official",
            updatedAt: AT(100),
        });
        let correctionEmitted = false;
        const push: PushFn = asCloudCall(async ({ rows }: Parameters<PushFn>[0]) => {
            correctionEmitted = true;
            return { accepted: 0, nextSeq: 3, skipped: rows.length };
        });
        const pull = async ({ cursor }: { cursor: number; limit: number }) => ({
            cursor: correctionEmitted ? 2 : cursor,
            hasMore: false,
            rows: correctionEmitted
                ? [
                      txRow("t1", 2, 100, {
                          deviceId: "device-a",
                          fields: { currency: "VES", exchangeRateType: "custom" },
                      }),
                  ]
                : [],
        });

        await Effect.runPromise(runSync(db, { pull: asCloudCall(pull), push }));

        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row).toMatchObject({ amountUsd: null, exchangeRate: null, exchangeRateType: "custom" });
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(2);
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });

    it("keeps the entry and its loan on the same date when a bank correction and an offline edit race", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));
        await splitDinner(alpha);
        await splitDinner(beta);
        for (const db of [alpha, beta]) {
            await Effect.runPromise(runSync(db, server.transport));
        }
        await Effect.runPromise(runSync(alpha, server.transport));

        // The bank moves only the date; beta's later offline edit keeps the whole old row.
        await server.push({
            deviceId: "device-bank",
            rows: [
                txRow("dinner", 0, 1002, {
                    deviceId: "device-bank",
                    fields: { date: 9000, day: 9000, month: 9000 },
                }),
            ],
        });
        await beta
            .update(transactions)
            .set({ note: "edited offline", updatedAt: AT(3000) })
            .where(eqId("dinner"));

        await Effect.runPromise(runSync(alpha, server.transport));

        const [pulledEntry] = await alpha.select().from(transactions).where(eqId("dinner"));
        const [alignedLoan] = await alpha.select().from(transfers).where(eq(transfers.id, "loan"));
        expect(pulledEntry?.date.getTime()).toBe(9000);
        expect(alignedLoan?.date.getTime()).toBe(9000);

        await Effect.runPromise(runSync(alpha, server.transport));
        expect(server.rows.get("transfers loan")?.fields.date).toBe(9000);

        await Effect.runPromise(runSync(beta, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        for (let round = 0; round < 3; round += 1) {
            await Effect.runPromise(runSync(alpha, server.transport));
            await Effect.runPromise(runSync(beta, server.transport));
        }

        for (const db of [alpha, beta]) {
            await expect(Effect.runPromise(runSync(db, server.transport))).resolves.toMatchObject({ pushed: 0 });
            const [entry] = await db.select().from(transactions).where(eqId("dinner"));
            const [loan] = await db.select().from(transfers).where(eq(transfers.id, "loan"));
            if (entry === undefined || loan === undefined) {
                throw new Error("expected the split");
            }
            expect(entry.date.getTime()).toBe(1000);
            expect(entry.note).toBe("edited offline");
            expect(loan.date.getTime()).toBe(1000);
            expect(loan.day.getTime()).toBe(1000);
            expect(loan.month.getTime()).toBe(1000);
            expect(loan.fromAmount).toBe(40);
            expect(loan.toAmount).toBe(40);
        }
        expect(server.rows.get("transactions dinner")?.fields.date).toBe(1000);
        expect(server.rows.get("transfers loan")?.fields.date).toBe(1000);
        expect(server.rows.get("transfers loan")?.fields.fromAmount).toBe(40);
    });

    it("settles a split loan between two phones that hold different dates for its entry", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        for (const db of [alpha, beta]) {
            await Effect.runPromise(setSyncEnabled(db, true));
            await splitDinner(db);
            await Effect.runPromise(runSync(db, server.transport));
        }
        await beta
            .update(transactions)
            .set({ date: AT(9000) })
            .where(eqId("dinner"));
        await beta.delete(outbox);
        await server.push({ deviceId: "device-web", rows: [txRow("lunch", 0, 2000)] });

        for (let round = 0; round < 5; round += 1) {
            await Effect.runPromise(runSync(beta, server.transport));
            await Effect.runPromise(runSync(alpha, server.transport));
        }

        expect(server.rows.get("transfers loan")?.updatedAt).toBe(1001);
    });

    it("replicates an account, dates as epochs and the local path withheld", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));

        await alpha.insert(accounts).values({
            checkedAt: AT(5000),
            creditLimit: 5000,
            currency: "EUR",
            dateCreated: AT(3000),
            id: "acct-1",
            imageUri: "file:///alpha/container/photo.jpg",
            initialBalance: 250,
            initialBalanceDate: AT(4000),
            initialBalanceUsd: 270,
            interestRate: 0.185,
            maturityDate: AT(9000),
            name: "Checking",
            paymentDay: 10,
            sortOrder: 2,
            statementDay: 25,
            statementDue: "2026-12-05/2026-12-28",
            updatedAt: AT(3000),
        });
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        const [row] = await beta.select().from(accounts);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.name).toBe("Checking");
        expect(row.currency).toBe("EUR");
        expect(row.initialBalance).toBe(250);
        expect(row.initialBalanceUsd).toBe(270);
        expect(row.initialBalanceDate.getTime()).toBe(4000);
        expect(row.dateCreated.getTime()).toBe(3000);
        expect(row.sortOrder).toBe(2);
        expect(row.checkedAt?.getTime()).toBe(5000);
        expect([row.creditLimit, row.statementDay, row.paymentDay]).toStrictEqual([5000, 25, 10]);
        expect(row.statementDue).toBe("2026-12-05/2026-12-28");
        expect(row.interestRate).toBe(0.185);
        expect(row.maturityDate?.getTime()).toBe(9000);
        expect(row.imageUri).toBeNull();
        await expect(Effect.runPromise(outboxPendingCount(beta))).resolves.toBe(0);
    });

    it("carries a check stamped after the account had already synced", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));
        await alpha.insert(accounts).values({
            currency: "USD",
            dateCreated: AT(1000),
            id: "acct-1",
            initialBalanceDate: AT(1000),
            name: "Checking",
            updatedAt: AT(1000),
        });
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        await Effect.runPromise(accountsRepo.markChecked(alpha, { currency: "USD", id: "acct-1" }, AT(9000)));
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        const [row] = await beta.select().from(accounts);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.checkedAt?.getTime()).toBe(9000);
    });

    it("carries an account's archive and its restore to another device", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));
        await alpha.insert(accounts).values({
            currency: "USD",
            dateCreated: AT(1000),
            id: "acct-1",
            initialBalanceDate: AT(1000),
            name: "Checking",
            updatedAt: AT(1000),
        });
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        await Effect.runPromise(accountsRepo.archive(alpha, "acct-1", AT(9000)));
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        const [archived] = await beta.select().from(accounts);
        if (archived === undefined) {
            throw new Error("expected archived");
        }
        expect(archived.archivedAt?.getTime()).toBe(9000);

        await Effect.runPromise(accountsRepo.restore(beta, "acct-1", AT(10_000)));
        await Effect.runPromise(runSync(beta, server.transport));
        await Effect.runPromise(runSync(alpha, server.transport));
        const [restored] = await alpha.select().from(accounts);
        if (restored === undefined) {
            throw new Error("expected restored");
        }
        expect(restored.archivedAt).toBeNull();
    });

    it("converges a concurrent edit to the same row on the later writer", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));

        await addTransaction(alpha, "t1", { note: "seed", updatedAt: AT(1000) });
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        await bumpNote(alpha, "t1", "from-alpha", 2000);
        await bumpNote(beta, "t1", "from-beta", 3000);
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        await Effect.runPromise(runSync(alpha, server.transport));

        const [alphaRow] = await alpha.select().from(transactions);
        const [betaRow] = await beta.select().from(transactions);
        expect(alphaRow?.note).toBe("from-beta");
        expect(betaRow?.note).toBe("from-beta");
    });

    it("keeps a row deleted when a tombstone races an edit", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));

        await addTransaction(alpha, "t1", { updatedAt: AT(1000) });
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        // Beta's later edit still loses: R1 does not consult the clock.
        await tombstone(alpha, "t1", 2000);
        await bumpNote(beta, "t1", "still-here", 9000);
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        for (const db of [alpha, beta]) {
            const [row] = await db.select().from(transactions);
            if (row === undefined) {
                throw new Error("expected row");
            }
            expect(row.deletedAt).not.toBeNull();
        }
    });

    it("carries a restore from Recently Deleted to the other device, and a later delete back", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));
        const liveOn = async (db: Database) => {
            const [first] = await db.select().from(transactions);
            return first?.deletedAt === null;
        };

        await addTransaction(alpha, "t1");
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        await Effect.runPromise(transactionsRepo.remove(alpha, "t1", AT(2000)));
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));

        await Effect.runPromise(transactionsRepo.restore(beta, "t1", AT(3000)));
        await Effect.runPromise(runSync(beta, server.transport));
        await Effect.runPromise(runSync(alpha, server.transport));
        await expect(liveOn(alpha)).resolves.toBe(true);

        await Effect.runPromise(
            pullAndApply(
                alpha,
                asCloudCall(async ({ limit }: { limit: number }) => await server.pull({ cursor: 0, limit }))
            )
        );
        await expect(liveOn(alpha)).resolves.toBe(true);

        await Effect.runPromise(transactionsRepo.remove(alpha, "t1", AT(4000)));
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        await expect(liveOn(beta)).resolves.toBe(false);
    });

    it("rereads once after the upgrade: takes the restores it rejected, re-pushes the ones it made", async () => {
        const db = makeDb();
        const server = makeServer();
        const wire = (localId: string, at: number, extra: Partial<WireRow> = {}): WireRow => {
            const { deviceId: _deviceId, seq: _seq, ...row } = txRow(localId, 0, at, { deletedAt: at });
            return { ...row, ...extra };
        };
        await server.push({
            deviceId: "device-b",
            rows: [
                wire("restored-here", 2000),
                wire("restored-there", 2000),
                wire("restored-there", 2500, { deletedAt: null, restoredAt: 2500 }),
                wire("from-archive", 2000),
                wire("deleted", 2000),
            ],
        });
        await addTransaction(db, "restored-here", { updatedAt: AT(3000) });
        await addTransaction(db, "restored-there", { deletedAt: AT(2000), updatedAt: AT(2000) });
        await addTransaction(db, "from-archive", { updatedAt: AT(1500) });
        await addTransaction(db, "deleted", { deletedAt: AT(2000), updatedAt: AT(2000) });
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(setSyncCursor(db, 5));
        await Effect.runPromise(Meta.set(db, "syncRestoresReread", true));

        await Effect.runPromise(runSync(db, server.transport));
        await Effect.runPromise(runSync(db, server.transport));

        const deletedAt = async (id: string) => {
            const [row] = await db.select().from(transactions).where(eqId(id));
            return row?.deletedAt?.getTime() ?? null;
        };
        await expect(deletedAt("restored-there")).resolves.toBeNull();
        await expect(deletedAt("restored-here")).resolves.toBeNull();
        await expect(deletedAt("from-archive")).resolves.toBeNull();
        await expect(deletedAt("deleted")).resolves.toBe(2000);
        expect(server.rows.get("transactions restored-here")?.deletedAt).toBeNull();
        expect(server.rows.get("transactions from-archive")?.deletedAt).toBe(2000);
        await expect(Effect.runPromise(Meta.has(db, "syncRestoresReread"))).resolves.toBe(false);
    });

    it("applies a pull without losing an unpushed local edit to another row", async () => {
        const alpha = makeDb();
        const beta = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(alpha, true));
        await Effect.runPromise(setSyncEnabled(beta, true));

        await addTransaction(alpha, "remote-row", { note: "from-alpha" });
        await Effect.runPromise(runSync(alpha, server.transport));

        await addTransaction(beta, "local-row", { note: "unsent" });
        const applied = await Effect.runPromise(pullAndApply(beta, server.pullFn));

        expect(applied.applied).toBe(1);
        await expect(Effect.runPromise(outboxPendingCount(beta))).resolves.toBe(1);
        const notes = (await beta.select().from(transactions)).map((row) => row.note).sort();
        expect(notes).toStrictEqual(["from-alpha", "unsent"]);
    });

    it("stops rather than looping when a page does not advance the cursor", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        let calls = 0;

        await Effect.runPromise(
            pullAndApply(
                db,
                asCloudCall(async () => {
                    calls += 1;
                    return { cursor: 0, hasMore: true, rows: [txRow("t1", 1, 5000)] };
                })
            )
        );

        expect(calls).toBe(1);
    });

    it("re-reads only the tables an older build skipped, leaving a restored entry live", async () => {
        const db = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(db, true));
        server.rows.set("transactions restored", txRow("restored", 1, 5000, { deletedAt: 5000 }));
        server.rows.set("installmentPlans plan-1", {
            deletedAt: null,
            deviceId: "device-b",
            fields: { accountId: "acct-1", dateCreated: 4000, transactionId: "restored" },
            localId: "plan-1",
            seq: 2,
            table: "installmentPlans",
            updatedAt: 4000,
        });
        await addTransaction(db, "restored", { updatedAt: AT(6000) });
        await db.delete(outbox);
        await Effect.runPromise(Meta.set(db, "syncCursor", 9));
        await Effect.runPromise(Meta.set(db, "syncReread", "installmentPlans,installments,transfers"));

        await Effect.runPromise(pullAndApply(db, server.pullFn));

        const [entry] = await db.select().from(transactions).where(eqId("restored"));
        if (entry === undefined) {
            throw new Error("expected entry");
        }
        expect(entry?.deletedAt).toBeNull();
        await expect(db.select().from(installmentPlans)).resolves.toHaveLength(1);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(9);
        await expect(Effect.runPromise(Meta.get(db, "syncReread"))).resolves.toBeNull();
    });

    it("keeps the account's moved due date when a phone updates with an unsent edit", async () => {
        const db = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.insert(accounts).values({
            currency: "USD",
            dateCreated: AT(1000),
            id: "visa",
            initialBalanceDate: AT(1000),
            name: "Visa",
            updatedAt: AT(6000),
        });
        await Effect.runPromise(Meta.set(db, "syncReread", "accounts"));

        await Effect.runPromise(drainOutbox(db, server.pushFn));
        expect(server.rows.get("accounts visa")?.fields).not.toHaveProperty("statementDue");

        await Effect.runPromise(Meta.remove(db, ["syncReread"]));
        await db.update(accounts).set({ updatedAt: AT(7000) });
        await Effect.runPromise(drainOutbox(db, server.pushFn));
        expect(server.rows.get("accounts visa")?.fields).toHaveProperty("statementDue", null);
    });

    it("learns the account's moved due date when a card is edited while the updated phone reads it", async () => {
        const db = makeDb();
        const server = makeServer();
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.insert(accounts).values({
            currency: "USD",
            dateCreated: AT(1000),
            id: "visa",
            initialBalanceDate: AT(1000),
            name: "Visa",
            updatedAt: AT(6000),
        });
        await Effect.runPromise(drainOutbox(db, server.pushFn));
        const stored = server.rows.get("accounts visa");
        if (stored === undefined) {
            throw new Error("expected the card on the server");
        }
        stored.fields = { ...stored.fields, statementDue: "2026-12-25/2027-01-28" };
        await Effect.runPromise(Meta.set(db, "syncReread", "accounts"));

        await db.update(accounts).set({ name: "Visa Gold", updatedAt: AT(7000) });
        await Effect.runPromise(pullAndApply(db, server.pullFn));
        await Effect.runPromise(drainOutbox(db, server.pushFn));
        await Effect.runPromise(pullAndApply(db, server.pullFn));

        const [card] = await db.select().from(accounts).where(eq(accounts.id, "visa"));
        expect(card).toMatchObject({ name: "Visa Gold", statementDue: "2026-12-25/2027-01-28" });
        await expect(Effect.runPromise(Meta.get(db, "syncReread"))).resolves.toBeNull();
    });

    it("does not pull while the gate is shut", async () => {
        const db = makeDb();
        let calls = 0;

        await Effect.runPromise(
            pullAndApply(
                db,
                asCloudCall(async () => {
                    calls += 1;
                    return { cursor: 0, hasMore: false, rows: [] };
                })
            )
        );

        expect(calls).toBe(0);
    });
});

describe("a savings goal from a build that predates the start anchor", () => {
    function legacyGoal(overrides: { deletedAt?: number | null; targetDate?: number | null } = {}): PulledRow {
        return {
            deletedAt: overrides.deletedAt ?? null,
            deviceId: "device-b",
            fields: {
                accountId: "acct-1",
                currency: "USD",
                dateCreated: 1000,
                name: "Emergency fund",
                sortOrder: 0,
                targetAmount: 5000,
                targetAmountUsd: 5000,
                targetDate: overrides.targetDate === undefined ? 9000 : overrides.targetDate,
            },
            localId: "goal-1",
            seq: 1,
            table: "savingsGoals",
            updatedAt: 5000,
        };
    }

    async function withAccount(db: Database): Promise<void> {
        await db.insert(accounts).values({
            currency: "USD",
            dateCreated: AT(1000),
            id: "acct-1",
            initialBalance: 0,
            initialBalanceDate: AT(1000),
            name: "Savings",
            updatedAt: AT(1000),
        });
    }

    it("lands with the start anchor defaulted rather than nulled", async () => {
        const db = makeDb();
        await withAccount(db);

        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [legacyGoal()] }));

        const [row] = await db.select().from(savingsGoals);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.startAmount).toBe(0);
        expect(row.startAmountUsd).toBe(0);
        expect(row.targetDate.getTime()).toBe(9000);
    });

    it("leaves out a dateless goal without queueing a delete, and shows it once it has a date", async () => {
        const db = makeDb();
        await withAccount(db);
        await Effect.runPromise(Meta.set(db, "syncEnabled", true));
        const queuedGoals = () => db.select().from(outbox).where(eq(outbox.tableName, "savingsGoals"));

        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [legacyGoal()] }));
        await Effect.runPromise(
            applyPulledRows(db, { cursor: 2, rows: [{ ...legacyGoal({ targetDate: null }), seq: 2, updatedAt: 6000 }] })
        );
        await expect(db.select().from(savingsGoals)).resolves.toStrictEqual([]);
        await expect(queuedGoals()).resolves.toStrictEqual([]);

        await Effect.runPromise(
            applyPulledRows(db, { cursor: 3, rows: [{ ...legacyGoal(), seq: 3, updatedAt: 7000 }] })
        );
        const [goal] = await db.select().from(savingsGoals);
        expect(goal).toMatchObject({ deletedAt: null, targetDate: AT(9000) });
    });

    it("brings back a dated goal over the tombstone an older build wrote for it", async () => {
        const db = makeDb();
        await withAccount(db);
        await db.insert(savingsGoals).values({
            accountId: "acct-1",
            currency: "USD",
            dateCreated: AT(1000),
            deletedAt: AT(8000),
            id: "goal-1",
            name: "Emergency fund",
            targetAmount: 5000,
            targetDate: AT(0),
            updatedAt: AT(8000),
        });

        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [legacyGoal()] }));

        const [goal] = await db.select().from(savingsGoals);
        expect(goal).toMatchObject({ deletedAt: null, targetDate: AT(9000) });
    });

    it("applies the rest of a page that holds a dateless goal", async () => {
        const db = makeDb();
        await withAccount(db);

        const applied = await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [legacyGoal({ targetDate: null }), txRow("t-live", 2, 5000, { fields: { note: "kept" } })],
            })
        );

        expect(applied.applied).toBe(1);
        const [kept] = await db.select().from(transactions);
        if (kept === undefined) {
            throw new Error("expected kept");
        }
        expect(kept.note).toBe("kept");
    });

    it("survives the migration when it was deleted before upgrading", async () => {
        // A deleted dateless goal survives the rebuild: dropping it would strand its offline delete's outbox entry,
        // which `drainOutbox` clears unpushed, so other devices would keep the goal.
        const db = makeDb();
        await withAccount(db);
        await Effect.runPromise(
            applyPulledRows(db, { cursor: 1, rows: [legacyGoal({ deletedAt: 6000, targetDate: null })] })
        );

        const [row] = await db.select().from(savingsGoals);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.deletedAt).not.toBeNull();
        expect(row.targetDate).not.toBeNull();
    });

    it("still applies a dateless goal's tombstone, so a delete is never lost", async () => {
        const db = makeDb();
        await withAccount(db);
        await Effect.runPromise(applyPulledRows(db, { cursor: 1, rows: [legacyGoal()] }));

        await Effect.runPromise(
            applyPulledRows(db, { cursor: 2, rows: [legacyGoal({ deletedAt: 6000, targetDate: null })] })
        );

        const [row] = await db.select().from(savingsGoals);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.deletedAt).not.toBeNull();
    });
});

describe("an account from a build that predates account kinds", () => {
    it("lands as an asset rather than failing the page", async () => {
        const db = makeDb();

        await Effect.runPromise(
            applyPulledRows(db, {
                cursor: 1,
                rows: [
                    {
                        deletedAt: null,
                        deviceId: "device-b",
                        fields: {
                            currency: "USD",
                            dateCreated: 1000,
                            initialBalance: 0,
                            initialBalanceDate: 1000,
                            name: "Savings",
                            sortOrder: 0,
                        },
                        localId: "acct-1",
                        seq: 1,
                        table: "accounts",
                        updatedAt: 5000,
                    },
                ],
            })
        );

        const [row] = await db.select().from(accounts);
        if (row === undefined) {
            throw new Error("expected row");
        }
        expect(row.kind).toBe("asset");
    });
});

describe("a signed-out server answer", () => {
    const emptyPush: PushFn = asCloudCall(async () => ({ accepted: 0, nextSeq: 1, skipped: 0 }));

    it("keeps the cursor and the re-read markers when a pull answers null", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(setSyncCursor(db, 4));
        await Effect.runPromise(Meta.set(db, "syncReread", "transactions"));
        await Effect.runPromise(Meta.set(db, "syncRestoresReread", true));

        const error = await Effect.runPromise(
            runSync(db, { pull: asCloudCall(async () => null), push: emptyPush }).pipe(Effect.flip)
        );

        expect(error).toBeInstanceOf(SyncSignedOut);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(4);
        await expect(Effect.runPromise(Meta.get(db, "syncReread"))).resolves.toBe("transactions");
        await expect(Effect.runPromise(Meta.get(db, "syncRestoresReread"))).resolves.toBe(true);
    });

    it("keeps every queued row when a push answers null", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "t1");
        await addTransaction(db, "t2");

        const error = await Effect.runPromise(
            runSync(db, {
                pull: asCloudCall(async ({ cursor }: Parameters<PullFn>[0]) => ({ cursor, hasMore: false, rows: [] })),
                push: asCloudCall(async () => null),
            }).pipe(Effect.flip)
        );

        expect(error).toBeInstanceOf(SyncSignedOut);
        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(2);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(0);
    });

    it("keeps a page that landed before a null answer and fails the pass", async () => {
        const db = makeDb();
        await Effect.runPromise(setSyncEnabled(db, true));
        let calls = 0;
        const pull: PullFn = asCloudCall(async () => {
            calls += 1;
            return calls === 1 ? { cursor: 1, hasMore: true, rows: [txRow("t1", 1, 5000)] } : null;
        });

        const error = await Effect.runPromise(runSync(db, { pull, push: emptyPush }).pipe(Effect.flip));

        expect(error).toBeInstanceOf(SyncSignedOut);
        const rows = await db.select().from(transactions);
        expect(rows.map((row) => row.id)).toStrictEqual(["t1"]);
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(1);
    });
});

async function bumpNote(db: Database, id: string, note: string, at: number): Promise<void> {
    await db
        .update(transactions)
        .set({ note, updatedAt: AT(at) })
        .where(eqId(id));
}

async function tombstone(db: Database, id: string, at: number): Promise<void> {
    await db
        .update(transactions)
        .set({ deletedAt: AT(at), updatedAt: AT(at) })
        .where(eqId(id));
}

describe("a plan edited while another device was away", () => {
    const DAY_MS = 86_400_000;
    const bought = new Date(2026, 9, 18, 15);

    /** Two devices holding the same $100 plan, in 4 monthly installments of $25. */
    async function twoDevices() {
        const server = makeServer();
        const [alpha, beta] = [makeDb(), makeDb()];
        for (const db of [alpha, beta]) {
            await Effect.runPromise(setSyncEnabled(db, true));
        }
        const accountId = await Effect.runPromise(
            accountsRepo.create(alpha, { currency: "USD", kind: "liability", name: "Card" })
        );
        const { planId, transactionId } = await Effect.runPromise(
            installmentsRepo.createOrder(alpha, {
                purchase: {
                    accountId,
                    amount: 100,
                    categoryId: null,
                    currency: "USD",
                    date: bought,
                    details: null,
                    income: false,
                    note: "Desk",
                },
                schedule: generateSchedule({
                    amount: { total: 100 },
                    count: 4,
                    currency: "USD",
                    interval: { every: 1, kind: "months" },
                    purchaseDay: bought,
                }),
            })
        );
        await Effect.runPromise(runSync(alpha, server.transport));
        await Effect.runPromise(runSync(beta, server.transport));
        const edit = async (db: Database, price: number, count: number) =>
            await Effect.runPromise(
                installmentsRepo.updatePurchase(
                    db,
                    transactionId,
                    {
                        accountId,
                        amount: price,
                        categoryId: null,
                        currency: "USD",
                        date: bought,
                        details: null,
                        income: false,
                        note: "Desk",
                    },
                    { plan: { count, every: "monthly", firstDue: null } }
                )
            );
        const settle = async (order: readonly Database[]) => {
            for (const db of [...order, ...order]) {
                await Effect.runPromise(runSync(db, server.transport));
            }
        };
        const read = (db: Database) => {
            const [entry] = readPlans(db, bought);
            const { paid, remaining, rows = [] } = entry?.standing ?? {};
            return { amounts: rows.map(({ row }) => row.amount), paid, price: entry?.purchase?.amount, remaining };
        };
        return { alpha, beta, edit, planId, read, settle };
    }

    it.each(["the edit", "the payment"])(
        "still adds up to the price when %s reaches the server first",
        async (first) => {
            const { alpha, beta, edit, planId, read, settle } = await twoDevices();
            const late = new Date(Date.now() + DAY_MS);
            const stale = readPlans(beta, bought)[0]?.standing.rows ?? [];

            await edit(alpha, 160, 5);
            await Effect.runPromise(
                installmentsRepo.recordPayment(beta, { amount: 30, date: bought, planId, source: null })
            );
            // On a clock running ahead, so only the era tells that they were made on the old schedule.
            await Effect.runPromise(
                installmentsRepo.updateInstallment(beta, stale[2]?.row.id ?? "", { amount: 90 }, late)
            );

            await settle(first === "the edit" ? [alpha, beta] : [beta, alpha]);

            for (const db of [alpha, beta]) {
                expect(read(db)).toStrictEqual({ amounts: [32, 32, 32, 32, 32], paid: 30, price: 160, remaining: 130 });
            }
        }
    );

    it("keeps one of each installment when both devices add the same one", async () => {
        const { alpha, beta, edit, read, settle } = await twoDevices();
        await edit(alpha, 150, 5);
        await new Promise((resolve) => {
            setTimeout(resolve, 5);
        });
        await edit(beta, 200, 5);
        await settle([alpha, beta]);
        for (const db of [alpha, beta]) {
            expect(read(db)).toMatchObject({ amounts: [40, 40, 40, 40, 40], price: 200 });
        }
    });
});
