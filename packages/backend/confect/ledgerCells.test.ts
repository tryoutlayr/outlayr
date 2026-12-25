/// <reference types="vite/client" />

import { compareLedgerCells, LEDGER_CELLS_VERSION, ledgerCellsOf, ledgerCutoff } from "@outlayr/money/ledger-cells";
import type { HomeHistory } from "@outlayr/money/ledger-cells";
import { accountBalances, rateTableOf } from "@outlayr/money/ledger-view";
import { fixedOffset } from "@outlayr/money/ledger-zone";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import type { AccountsDoc, TransactionsDoc } from "./_generated/docs";
import { compactRows, expandPage } from "./lib/compactSync";
import { SYNCED_TABLES } from "./lib/syncTables";
import { toWire } from "./sync";
import { authenticatedAs, modules, seedProUser } from "./test.helpers";
import type { SeededIdentity } from "./test.helpers";

function harness() {
    const t = convexTest(schema, modules);
    revenuecatTest.register(t);
    return t;
}

type TestClient = TestConvex<typeof schema>;
type PushRow = FunctionArgs<typeof api.sync.push>["rows"][number];
type PulledRow = NonNullable<FunctionReturnType<typeof api.sync.pullSinceV2>>["rows"][number];
type PullSinceArgs = FunctionArgs<typeof api.sync.pullSinceV2>;
type PullTables = NonNullable<PullSinceArgs["tables"]>;
type TransactionArm = Extract<PushRow, { table: "transactions" }>;
type AccountArm = Extract<PushRow, { table: "accounts" }>;

const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2026, 0, 25);
const DAYS = 60;
const LOCAL_IDS = [
    "entry-1",
    "entry-2",
    "entry-3",
    "entry-4",
    "entry-5",
    "transfer-1",
    "transfer-2",
    "payment-1",
    "move-1",
];

const MANY_IDS = [
    ...Array.from({ length: 40 }, (_, index) => `entry-${index}`),
    ...Array.from({ length: 10 }, (_, index) => `transfer-${index}`),
    ...Array.from({ length: 5 }, (_, index) => `payment-${index}`),
    ...Array.from({ length: 5 }, (_, index) => `move-${index}`),
];

const holder = (localId: string, currency: string): PushRow => ({
    deletedAt: null,
    fields: {
        currency,
        customColor: null,
        dateCreated: FIRST_DAY,
        emoji: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        initialBalance: 100,
        initialBalanceDate: FIRST_DAY,
        initialBalanceUsd: null,
        name: localId,
        sortOrder: 0,
    },
    localId,
    table: "accounts",
    updatedAt: 1,
});

const order = (localId: string, accountId: string): PushRow => ({
    deletedAt: null,
    fields: { accountId, dateCreated: FIRST_DAY, transactionId: "entry-0" },
    localId,
    table: "installmentPlans",
    updatedAt: 1,
});

// A push rebuilds a stored row as the wire sees it: no system fields, no storage-only columns.
function transactionPush(
    doc: TransactionsDoc,
    updatedAt: number,
    changes: Partial<TransactionArm["fields"]> = {},
    deletedAt: number | null = null,
    localId = doc.localId
): TransactionArm {
    const {
        _creationTime,
        _id,
        deletedAt: _storedDeletedAt,
        deviceId: _deviceId,
        imageUri: _imageUri,
        localId: _storedLocalId,
        restoredAt,
        seq: _seq,
        updatedAt: _storedUpdatedAt,
        userId: _userId,
        ...fields
    } = doc;
    return {
        deletedAt,
        fields: { ...fields, accountId: fields.accountId ?? null, ...changes },
        localId,
        ...(restoredAt != null && { restoredAt }),
        table: "transactions",
        updatedAt,
    };
}

function accountPush(doc: AccountsDoc, updatedAt: number, changes: Partial<AccountArm["fields"]> = {}): AccountArm {
    const {
        _creationTime,
        _id,
        deletedAt,
        deviceId: _deviceId,
        localId,
        restoredAt,
        seq: _seq,
        updatedAt: _storedUpdatedAt,
        userId: _userId,
        ...fields
    } = doc;
    return {
        deletedAt,
        fields: { ...fields, ...changes },
        localId,
        ...(restoredAt != null && { restoredAt }),
        table: "accounts",
        updatedAt,
    };
}

function seededRandom(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32;
        return state / 2 ** 32;
    };
}

function ledgerWriter(seed: number, ids: readonly string[] = LOCAL_IDS) {
    const random = seededRandom(seed);
    const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)] as T;
    const deleted = new Set<string>();
    let clock = 0;

    const fields = (localId: string): Pick<PushRow, "fields" | "table"> => {
        const date = FIRST_DAY + Math.floor(random() * DAYS) * DAY_MS + Math.floor(random() * DAY_MS);
        const amount = random() * 100;
        const amountUsd = random() < 0.25 ? null : random() * 100;
        if (localId.startsWith("transfer")) {
            return {
                fields: {
                    date,
                    dateCreated: date,
                    day: date,
                    exchangeRate: null,
                    exchangeRateType: null,
                    fromAccountId: pick(["cash", "bank"]),
                    fromAmount: amount,
                    fromAmountUsd: amountUsd,
                    fromCurrency: pick(["USD", "VES"]),
                    month: date,
                    note: "",
                    toAccountId: pick(["cash", "bank"]),
                    toAmount: random() * 100,
                    toAmountUsd: amountUsd,
                    toCurrency: pick(["USD", "VES"]),
                },
                table: "transfers",
            };
        }
        if (localId.startsWith("payment")) {
            return {
                fields: { amount, amountUsd, date, planId: pick(["plan-1", "plan-2"]) },
                table: "outsidePayments",
            };
        }
        if (localId.startsWith("move")) {
            return {
                fields: { accountId: pick(["cash", "bank"]), amount, amountUsd, date, note: "" },
                table: "outsideMoves",
            };
        }
        return {
            fields: {
                accountId: pick(["cash", "bank", null]),
                amount,
                amountUsd,
                categoryId: null,
                currency: pick(["USD", "VES"]),
                customColor: null,
                date,
                day: date,
                details: null,
                emoji: null,
                exchangeRate: null,
                exchangeRateType: null,
                icon: null,
                imageColor: null,
                imageKey: null,
                income: random() < 0.3,
                month: date,
                note: "",
                onceRecurring: false,
                recurringCoefficient: 1,
                recurringEndDate: null,
                recurringType: 0,
            },
            table: "transactions",
        };
    };

    return (count: number): PushRow[] =>
        Array.from({ length: count }, () => {
            const localId = pick(ids);
            clock += 1;
            const remove = random() < 0.2;
            const restoredAt = !remove && deleted.delete(localId) ? clock : undefined;
            if (remove) {
                deleted.add(localId);
            }
            // SAFETY: `fields` pairs each table with its own field set; the union cannot see that through a spread.
            return {
                ...fields(localId),
                deletedAt: remove ? clock : null,
                localId,
                restoredAt,
                updatedAt: clock,
            } as PushRow;
        });
}

const push = (t: TestClient, owner: SeededIdentity, rows: PushRow[], deviceId = "device-aaaa") =>
    authenticatedAs(t, owner).mutation(api.sync.push, { deviceId, rows });

const settle = (t: TestClient) => t.finishAllScheduledFunctions(vi.runAllTimers);

function transactionEntry(): TransactionArm {
    const [entry] = ledgerWriter(12, ["entry-1"])(1);
    if (entry?.table !== "transactions") {
        throw new Error("Missing transaction");
    }
    return entry;
}

async function cellsOfRows(t: TestClient, userId: string) {
    const live = <Row extends { deletedAt: number | null; userId: string }>(rows: Row[]) =>
        rows.filter((row) => row.userId === userId && row.deletedAt === null);
    return await t.run(async (ctx) =>
        ledgerCellsOf({
            outsideMoves: live(await ctx.db.query("outsideMoves").collect()),
            outsidePayments: live(await ctx.db.query("outsidePayments").collect()),
            transactions: live(await ctx.db.query("transactions").collect()),
            transfers: live(await ctx.db.query("transfers").collect()),
        })
    );
}

async function storedMonths(t: TestClient, userId: string) {
    return await t.run((ctx) =>
        ctx.db
            .query("ledgerCells")
            .withIndex("by_user_and_month", (q) => q.eq("userId", userId))
            .collect()
    );
}

async function expectCellsToMatchRows(t: TestClient, userId: string) {
    const months = await storedMonths(t, userId);
    const expected = await cellsOfRows(t, userId);
    expect(months.flatMap((month) => month.cells).sort(compareLedgerCells)).toStrictEqual(expected);
    const misfiled = months.filter(
        ({ cells, month }) => cells.length === 0 || cells.some((cell) => !cell.dateKey.startsWith(month))
    );
    expect(misfiled).toStrictEqual([]);
    return expected;
}

describe("ledger cells", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("stay equal to a fold of the live rows through edits, moves, deletes and restores from two devices", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        await t.mutation(internal.ledgerCells.rebuild, { step: null, userId: owner.userId });
        const write = ledgerWriter(7);

        let seen = 0;
        for (let round = 0; round < 25; round += 1) {
            await push(t, owner, write(1 + (round % 5)), round % 2 === 0 ? "device-aaaa" : "device-bbbb");
            await settle(t);
            seen = Math.max(seen, (await expectCellsToMatchRows(t, owner.userId)).length);
        }
        expect(seen).toBeGreaterThan(5);
    });

    it("never serves a projected opening across pending edits, backdated transfers or a new month", async () => {
        vi.setSystemTime(Date.UTC(2027, 4, 31));
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        const since = Date.UTC(2026, 4, 1);
        const read = (cutoff = since) =>
            client.query(api.sync.pullRecent, { accounts: true, since: cutoff, tables: ["accounts"] });
        const [entry] = ledgerWriter(12, ["entry-1"])(1);
        const [move] = ledgerWriter(15, ["transfer-1"])(1);
        if (entry?.table !== "transactions" || move?.table !== "transfers") {
            throw new Error("Missing movements");
        }
        const charge = {
            ...entry,
            deletedAt: null,
            fields: { ...entry.fields, income: false, currency: "USD", accountId: "cash", amount: 25 },
        };
        await push(t, owner, [holder("cash", "USD"), holder("bank", "USD"), charge]);
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);
        const initial = await read();
        expect(initial?.opening.map((cell) => cell.amount)).toStrictEqual([25]);
        expect(initial?.noEarlierTransfers).toBeTruthy();
        await push(t, owner, [{ ...charge, updatedAt: 10, fields: { ...charge.fields, amount: 75 } }]);
        await push(t, owner, [
            { ...move, deletedAt: null, fields: { ...move.fields, fromAccountId: "cash", toAccountId: "bank" } },
        ]);
        await expect(read()).resolves.toBeNull();
        await settle(t);
        const refreshed = await read();
        const live = await client.query(api.sync.pullRecent, { since, tables: ["accounts"] });
        expect(refreshed?.opening).toStrictEqual(live?.opening);
        expect(refreshed).toMatchObject({ noEarlierTransfers: false });
        expect(refreshed?.opening.some((cell) => cell.amount >= 75)).toBeTruthy();

        await push(t, owner, [{ ...charge, updatedAt: 20, fields: { ...charge.fields, date: since + DAY_MS } }]);
        await settle(t);
        const moved = await read();
        expect(moved?.rows.some((row) => row.localId === charge.localId)).toBeTruthy();
        const updated = await client.query(api.sync.pullRecent, { since, tables: ["accounts"] });
        expect(moved?.opening).toStrictEqual(updated?.opening);
        vi.setSystemTime(Date.UTC(2027, 5, 1));
        const next = Date.UTC(2026, 5, 1);
        await expect(read(next)).resolves.toBeNull();
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);
        const following = await read(next);
        expect(following?.rows.map((row) => row.localId)).not.toContain(charge.localId);
        expect(following?.since).toBe(next);
    });

    it("rebuilds a stalled refresh without interrupting batches that are still in flight", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        const build = () => client.mutation(api.ledgerCells.build, {});
        const read = () => client.query(api.sync.pullRecent, { since: FIRST_DAY, tables: ["transactions"] });
        await build();
        await settle(t);
        await push(t, owner, ledgerWriter(3)(12));
        // Simulate a failed batch that will never decrement its share of the pending count.
        await t.run(async (ctx) => {
            const state = await ctx.db
                .query("syncState")
                .withIndex("by_user", (q) => q.eq("userId", owner.userId))
                .unique();
            if (!state?.cells?.pending) {
                throw new Error("Expected an outstanding refresh");
            }
            await ctx.db.patch(state._id, { cells: { ...state.cells, pending: state.cells.pending + 1 } });
        });
        await settle(t);
        await build();
        await settle(t);
        await expect(read()).resolves.toBeNull();
        vi.setSystemTime(Date.now() + 10 * 60_000);
        await build();
        await settle(t);
        await expect(read()).resolves.not.toBeNull();
        await expectCellsToMatchRows(t, owner.userId);
    });

    it("project nothing for an account deleted before the scheduled run", async () => {
        const t = harness();
        await expect(t.mutation(internal.ledgerCells.project, { userId: "deleted" })).resolves.toBeNull();
    });

    it("are not kept for a ledger that was never built", async () => {
        const t = harness();
        const owner = await seedProUser(t);

        await push(t, owner, ledgerWriter(3)(20));
        await settle(t);

        await expect(storedMonths(t, owner.userId)).resolves.toStrictEqual([]);
    });

    it("includes tables missing from the recent window when a first visit needs a full pull", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        await push(t, owner, [
            ...ledgerWriter(3)(20),
            {
                table: "transactionTags",
                localId: "entry-tag",
                updatedAt: 100,
                deletedAt: null,
                fields: { tagId: "tag-1", transactionId: "entry-0" },
            },
        ]);
        const tables = [...SYNCED_TABLES];
        const result = await client.query(api.sync.bootstrap, {
            since: FIRST_DAY,
            tables: tables.filter((table) => table !== "transactionTags"),
            fallbackTables: tables,
        });
        if (!result?.whole) {
            throw new Error("Missing first page");
        }
        expect(result.recent).toBeNull();
        const page = expandPage(result.whole);
        expect(page.rows.find((row) => row.table === "transactionTags")?.localId).toBe("entry-tag");
        expect(page).toStrictEqual(await client.query(api.sync.pullSinceV2, { cursor: 0, tables }));
    });

    it("match the rows after a rebuild that pushes landed in the middle of", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const write = ledgerWriter(11);
        await push(t, owner, write(40));

        await t.mutation(internal.ledgerCells.rebuild, { step: null, userId: owner.userId });
        await push(t, owner, write(15), "device-bbbb");
        await settle(t);

        const cells = await expectCellsToMatchRows(t, owner.userId);
        expect(cells.length).toBeGreaterThan(5);
        const state = await t.run((ctx) =>
            ctx.db
                .query("syncState")
                .withIndex("by_user", (q) => q.eq("userId", owner.userId))
                .unique()
        );
        expect(state?.cells).toStrictEqual({ building: false, run: 1, version: LEDGER_CELLS_VERSION });
    });

    it("hand a page the rows since a day, the schedules before it, and the balance of the rest", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const asOwner = authenticatedAs(t, owner);
        const written = ledgerWriter(13, MANY_IDS)(300);
        const entry = written.find((row) => row.table === "transactions");
        const rent: PushRow[] = entry
            ? [
                  {
                      ...entry,
                      deletedAt: null,
                      fields: { ...entry.fields, accountId: "bank", date: FIRST_DAY, recurringType: 1 },
                      localId: "rent",
                      restoredAt: undefined,
                  },
              ]
            : [];
        await push(t, owner, [
            holder("cash", "USD"),
            holder("bank", "VES"),
            order("plan-1", "cash"),
            order("plan-2", "bank"),
            ...written,
            ...rent,
        ]);
        const since = FIRST_DAY + 30 * DAY_MS;
        const asked = { since: since + DAY_MS / 3, tables: ["accounts", "installmentPlans"] as const };

        const covered = (minimum: number) =>
            asOwner.query(api.ledgerCells.transferCoverage, { minimum, since: asked.since });
        await expect(covered(1)).resolves.toBeNull();
        await expect(asOwner.query(api.sync.pullRecent, { ...asked, tables: [...asked.tables] })).resolves.toBeNull();
        await asOwner.mutation(api.ledgerCells.build, {});
        await settle(t);
        await asOwner.mutation(api.ledgerCells.build, {});
        await settle(t);
        const page = await asOwner.query(api.sync.pullRecent, { ...asked, tables: [...asked.tables] });

        const all = await t.run(async (ctx) => ({
            accounts: await ctx.db.query("accounts").collect(),
            installmentPlans: await ctx.db.query("installmentPlans").collect(),
            outsideMoves: await ctx.db.query("outsideMoves").collect(),
            outsidePayments: await ctx.db.query("outsidePayments").collect(),
            state: await ctx.db.query("syncState").collect(),
            transactions: await ctx.db.query("transactions").collect(),
            transfers: await ctx.db.query("transfers").collect(),
        }));
        const sent = new Set(page?.rows.map((row) => `${row.table}:${row.localId}`));
        const kept = <Row extends { localId: string }>(table: string, rows: Row[]) =>
            rows.filter((row) => sent.has(`${table}:${row.localId}`));
        const recent = {
            ...all,
            outsideMoves: kept("outsideMoves", all.outsideMoves),
            outsidePayments: kept("outsidePayments", all.outsidePayments),
            transactions: kept("transactions", all.transactions),
            transfers: kept("transfers", all.transfers),
        };
        const early = [...recent.outsideMoves, ...recent.outsidePayments, ...recent.transactions, ...recent.transfers]
            .filter((row) => row.date < since)
            .map((row) => row.localId);
        const clock = { now: FIRST_DAY + DAYS * DAY_MS, offsetAt: fixedOffset(0) };
        const rates = rateTableOf([]);

        expect(all.state.map((state) => state.cells?.run)).toStrictEqual([1]);
        expect(page?.since).toBe(since);
        expect(early).toStrictEqual(["rent"]);
        const count = recent.transfers.length;
        expect([await covered(count), await covered(count + 1)]).toStrictEqual([true, false]);
        expect(recent.transactions.length).toBeLessThan(all.transactions.length);
        expect(
            accountBalances(recent, "USD", rates, clock, { cells: page?.opening ?? [], cutoff: since })
        ).toStrictEqual(accountBalances(all, "USD", rates, clock));
    });

    it("a light seed plus the pulls it skips equals the full pull through writes and deletes in between", async () => {
        const t = harness();
        const owner = await seedProUser(t);
        const asOwner = authenticatedAs(t, owner);
        const since = FIRST_DAY + 30 * DAY_MS;
        const written = ledgerWriter(23, MANY_IDS)(260);
        const seedEntry = written.find((row) => row.table === "transactions");
        const rent: PushRow[] = seedEntry
            ? [
                  {
                      ...seedEntry,
                      deletedAt: null,
                      fields: { ...seedEntry.fields, accountId: "bank", date: FIRST_DAY, recurringType: 1 },
                      localId: "rent",
                      restoredAt: undefined,
                      updatedAt: 1,
                  },
                  // Left alone after the seed, so the follow-up must skip it as held.
                  {
                      ...seedEntry,
                      deletedAt: null,
                      fields: { ...seedEntry.fields, accountId: "bank", date: FIRST_DAY, recurringType: 1 },
                      localId: "lease",
                      restoredAt: undefined,
                      updatedAt: 1,
                  },
                  // `pullRecent` reads dates below +Infinity, so this row reaches the browser only through the pull.
                  {
                      ...seedEntry,
                      deletedAt: null,
                      fields: {
                          ...seedEntry.fields,
                          accountId: "bank",
                          date: Number.POSITIVE_INFINITY,
                          recurringType: 0,
                      },
                      localId: "far-future",
                      restoredAt: undefined,
                      updatedAt: 1,
                  },
              ]
            : [];
        // A contiguous run of rows the seed holds, so some pages scan nothing but held rows.
        const packed: PushRow[] = seedEntry
            ? Array.from({ length: 24 }, (_, index) => ({
                  ...seedEntry,
                  deletedAt: null,
                  fields: { ...seedEntry.fields, accountId: "bank", date: since + DAY_MS, recurringType: 0 },
                  localId: `packed-${index}`,
                  restoredAt: undefined,
                  updatedAt: 1,
              }))
            : [];
        const tag: PushRow = {
            deletedAt: null,
            fields: { color: null, name: "festival", sortOrder: 0 },
            localId: "tag-1",
            table: "tags",
            updatedAt: 1,
        };
        const link: PushRow = {
            deletedAt: null,
            fields: { tagId: "tag-1", transactionId: "entry-0" },
            localId: "link-1",
            table: "transactionTags",
            updatedAt: 1,
        };
        await push(t, owner, [
            holder("cash", "USD"),
            holder("bank", "VES"),
            order("plan-1", "cash"),
            order("plan-2", "bank"),
            tag,
            link,
            ...written,
            ...rent,
            ...packed,
        ]);
        await asOwner.mutation(api.ledgerCells.build, {});
        await settle(t);
        await asOwner.mutation(api.ledgerCells.build, {});
        await settle(t);

        const seedTables = [...SYNCED_TABLES].filter((table) => table !== "transactionTags");
        const allTables = [...SYNCED_TABLES];
        const page = await asOwner.query(api.sync.pullRecent, { since, tables: seedTables });
        if (page === null) {
            throw new Error("the seed was refused");
        }
        expect(page.since).toBe(since);
        expect(page.through).toBeGreaterThan(0);
        const through = page.through ?? 0;

        const stored = await t.run(async (ctx) => ({
            accounts: await ctx.db.query("accounts").collect(),
            transactions: await ctx.db.query("transactions").collect(),
        }));
        const untouched = new Set(["far-future", "lease", "rent"]);
        const recent = stored.transactions.filter(
            (doc) => doc.deletedAt === null && doc.seq <= through && doc.date >= since && !untouched.has(doc.localId)
        );
        const old = stored.transactions.filter(
            (doc) => doc.deletedAt === null && doc.date < since && !untouched.has(doc.localId)
        );
        const [editMe, moveBack, deleteMe] = recent;
        const [moveForward, deleteOld] = old;
        const recurring = stored.transactions.find((doc) => doc.localId === "rent");
        const account = stored.accounts.find((doc) => doc.localId === "cash");
        if (!editMe || !moveBack || !deleteMe || !moveForward || !deleteOld || !recurring || !account) {
            throw new Error("the random ledger left the test without a row to move");
        }

        await push(t, owner, [
            transactionPush(editMe, 900, { amount: 1234, note: "edited" }),
            transactionPush(moveBack, 901, { date: FIRST_DAY - DAY_MS }),
            transactionPush(moveForward, 902, { date: since + DAY_MS }),
            transactionPush(deleteMe, 903, {}, 903),
            transactionPush(deleteOld, 904, {}, 904),
            transactionPush(recurring, 905, {}, 905),
            accountPush(account, 906, { name: "renamed" }),
            transactionPush(editMe, 907, { amount: 5, date: since + 2 * DAY_MS }, null, "new-recent"),
            transactionPush(editMe, 908, { amount: 6, date: FIRST_DAY }, null, "new-old"),
        ]);
        await settle(t);

        const keyOf = (row: PulledRow) => `${row.table}:${row.localId}`;
        const seedCopy = new Map<string, PulledRow>();
        for (const row of page.rows) {
            seedCopy.set(keyOf(row), row);
        }

        const PULL_LIMIT = 7;
        const MAX_PAGES = 500;
        const pullAll = async (
            start: Map<string, PulledRow>,
            seeded?: { since: number; tables: typeof seedTables; through: number }
        ) => {
            const held = new Map(start);
            const sent = new Set<string>();
            let cursor = 0;
            let returned = 0;
            let pages = 0;
            let empty = 0;
            for (; pages < MAX_PAGES; pages += 1) {
                const answer = await asOwner.query(api.sync.pullSinceV2, {
                    cursor,
                    limit: PULL_LIMIT,
                    ...(seeded && { seeded }),
                    tables: allTables,
                });
                if (answer === null) {
                    throw new Error("the pull was refused");
                }
                returned += answer.rows.length;
                for (const row of answer.rows) {
                    sent.add(keyOf(row));
                }
                if (answer.rows.length === 0 && answer.hasMore) {
                    empty += 1;
                }
                for (const row of answer.rows) {
                    if (row.seq > cursor) {
                        held.set(keyOf(row), row);
                    }
                }
                ({ cursor } = answer);
                if (!answer.hasMore) {
                    break;
                }
            }
            expect(pages).toBeLessThan(MAX_PAGES);
            return { empty, held, returned, sent };
        };

        const seeded = await pullAll(seedCopy, { since, tables: seedTables, through });
        const full = await pullAll(new Map());
        const sorted = (rows: Map<string, PulledRow>) =>
            [...rows.entries()].sort(([left], [right]) => left.localeCompare(right));

        expect(sorted(seeded.held)).toStrictEqual(sorted(full.held));
        // Exactly what the seed lacked or what changed after it: a held row sent again means the filter drifted.
        const owed = [...full.held].flatMap(([key, row]) => (!seedCopy.has(key) || row.seq > through ? [key] : []));
        expect([...seeded.sent].sort()).toStrictEqual(owed.sort());
        expect(seeded.returned).toBeLessThan(full.returned);
        expect(seeded.empty).toBeGreaterThan(0);
    });

    it("preserves edits, tombstones and older schedules across compact pages and window refreshes", async () => {
        vi.setSystemTime(Date.UTC(2026, 3, 1));
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        const entry = transactionEntry();
        const since = FIRST_DAY;
        const purchases = Array.from({ length: 36 }, (_, i) => ({
            ...entry,
            deletedAt: null,
            fields: {
                ...entry.fields,
                accountId: "cash",
                date: since + DAY_MS,
                recurringType: 0,
                note: i === 1 ? "" : "food",
            },
            localId: `entry-${i}`,
        }));
        const rent = {
            ...entry,
            deletedAt: null,
            fields: { ...entry.fields, accountId: "cash", date: since - 500 * DAY_MS, recurringType: 1 },
            localId: "rent",
        };
        await push(t, owner, [holder("cash", "USD"), ...purchases, rent]);
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);

        const tables = [...SYNCED_TABLES];
        const recent = async () => {
            const plain = await client.query(api.sync.pullRecent, { since, tables });
            const compact = await client.query(api.sync.pullRecent, { compact: true, since, tables });
            if (!plain || !compact) {
                throw new Error("Missing window");
            }
            expect(expandPage(compact)).toStrictEqual(plain);
            expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(plain).length);
            return plain.rows.map((row) => row.localId);
        };
        await expect(recent()).resolves.toContain("rent");
        const [edit, remove, move] = await t.run((ctx) => ctx.db.query("transactions").take(3));
        if (!edit || !remove || !move) {
            throw new Error("Missing entries");
        }
        await push(t, owner, [
            transactionPush(edit, 1000, { amount: 4321 }),
            transactionPush(remove, 1001, {}, 1001),
            transactionPush(move, 1002, { date: since - 600 * DAY_MS }),
        ]);
        await settle(t);
        const ids = await recent();
        expect(ids).not.toContain(remove.localId);
        expect(ids).not.toContain(move.localId);
        expect(ids).toContain("rent");
        let cursor = 0;
        for (;;) {
            const args = { cursor, limit: 24, tables };
            const plain = await client.query(api.sync.pullSinceV2, args);
            const compact = await client.query(api.sync.pullSinceV2, { ...args, compact: true });
            const dense = await client.query(api.sync.pullSinceV2, { ...args, compact: 2 });
            if (!plain || !compact || !dense) {
                throw new Error("Missing sync page");
            }
            expect(expandPage(compact)).toStrictEqual(plain);
            expect(expandPage(dense)).toStrictEqual(plain);
            if (!plain.hasMore) {
                expect(plain.rows.find((row) => row.localId === remove.localId)?.deletedAt).toBe(1001);
                break;
            }
            expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(plain).length);
            ({ cursor } = plain);
        }
    });

    it("refreshes prices at an unchanged cursor and invalidates the opening when a purchase moves into view", async () => {
        vi.setSystemTime(Date.UTC(2026, 3, 1));
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        const since = Date.UTC(2026, 2, 1);
        const tables: PullTables = ["accounts", "transactions"];
        const entry = transactionEntry();
        await push(t, owner, [
            holder("cash", "USD"),
            holder("bank", "EUR"),
            {
                ...entry,
                deletedAt: null,
                fields: {
                    ...entry.fields,
                    amount: 55,
                    accountId: "cash",
                    currency: "USD",
                    date: FIRST_DAY,
                    recurringType: 0,
                },
            },
        ]);
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);
        const args = { tables, since };
        const first = await client.query(api.sync.bootstrap, args);
        if (!first?.recent) {
            throw new Error("Missing recent ledger");
        }
        expect(first.recent.opening).toHaveLength(1);
        const warm = { ...args, ifThrough: first.through };
        await expect(t.query(api.sync.bootstrap, warm)).resolves.toBeNull();
        await t.run((ctx) =>
            ctx.db.insert("exchangeRates", {
                date: "2026-03-15",
                fetchedAt: since,
                quote: "EUR",
                rate: 0.92,
                rateType: "official",
                source: "frankfurter",
            })
        );
        const priced = await client.query(api.sync.bootstrap, warm);
        expect(priced?.recent).toBeUndefined();
        expect(priced?.rates).toMatchObject([{ quote: "EUR", rate: 0.92 }]);
        const saved = await t.run((ctx) => ctx.db.query("transactions").unique());
        if (!saved) {
            throw new Error("Missing purchase");
        }
        await push(t, owner, [transactionPush(saved, saved.updatedAt + 1, { date: since })]);
        await settle(t);
        const changed = await client.query(api.sync.bootstrap, warm);
        if (!changed?.recent) {
            throw new Error("Missing refreshed ledger");
        }
        expect(changed.recent.opening).toStrictEqual([]);
        expect(expandPage(changed.recent).rows.map((row) => row.localId)).toContain(saved.localId);
        const whole = await client.query(api.sync.bootstrap, { tables });
        if (!whole?.whole) {
            throw new Error("Missing full ledger");
        }
        expect(expandPage(whole.whole)).toStrictEqual(await client.query(api.sync.pullSinceV2, { cursor: 0, tables }));
    });

    it("advances past a fully seeded page and never drops history from a stale or recent-only window", async () => {
        vi.setSystemTime(Date.UTC(2026, 3, 1));
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        const entry = transactionEntry();
        const since = FIRST_DAY;
        const purchase = (localId: string, date: number): TransactionArm => ({
            ...entry,
            localId,
            deletedAt: null,
            restoredAt: undefined,
            updatedAt: 100,
            fields: { ...entry.fields, accountId: "cash", currency: "USD", date, note: localId, recurringType: 0 },
        });
        await push(t, owner, [
            holder("cash", "USD"),
            ...Array.from({ length: 30 }, (_, index) => purchase(`recent-${index}`, since + DAY_MS)),
        ]);
        await push(t, owner, [
            purchase("old", since - 500 * DAY_MS),
            { ...purchase("gone", since + DAY_MS), deletedAt: 100 },
        ]);
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);

        const window = await t.run((ctx) =>
            ctx.db
                .query("ledgerWindows")
                .withIndex("by_userId", (q) => q.eq("userId", owner.userId))
                .unique()
        );
        if (!window?.complete || !window.packed) {
            throw new Error("Missing complete window");
        }
        const tables: PullTables = ["transactions", "accounts"];
        const read = async (args: PullSinceArgs) => {
            const answer = await client.query(api.sync.pullSinceV2, args);
            if (!answer) {
                throw new Error("Missing page");
            }
            return expandPage(answer);
        };
        const seeded = { since, tables, through: window.through };
        const first = await read({ compact: true, cursor: 0, limit: 20, seeded, tables });
        expect(first).toStrictEqual({ cursor: 20, hasMore: true, rows: [] });
        const remaining = await read({ compact: true, cursor: first.cursor, limit: 20, seeded, tables });
        expect(remaining.rows.map((row) => row.localId).sort()).toStrictEqual(["gone", "old"]);
        expect(remaining.cursor).toBe(window.through);
        await expect(read({ compact: true, cursor: 0, seeded, tables })).resolves.toStrictEqual(remaining);
        await expect(read({ compact: 2, cursor: 0, seeded, tables })).resolves.toStrictEqual(remaining);

        const verify = async () => {
            const expected = await t.run(async (ctx) =>
                (
                    await ctx.db
                        .query("transactions")
                        .withIndex("by_user_and_seq", (q) => q.eq("userId", owner.userId))
                        .collect()
                ).map((doc) => toWire("transactions", doc))
            );
            const args: PullSinceArgs = { cursor: 0, tables: ["transactions"] };
            expect((await read(args)).rows).toStrictEqual(expected);
            expect((await read({ ...args, compact: true })).rows).toStrictEqual(expected);
            expect((await read({ ...args, compact: 2 })).rows).toStrictEqual(expected);
            return expected;
        };
        const rows = await verify();
        // An obsolete wire format is unusable even when its clock still matches.
        await t.run((ctx) => ctx.db.patch(window._id, { version: 0, packed: "[]" }));
        await verify();
        const recent = await client.query(api.sync.pullRecent, { compact: true, since, tables });
        if (!recent) {
            throw new Error("Missing recent rows");
        }
        expect(expandPage(recent).rows.filter((row) => row.table === "transactions")).toHaveLength(30);
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);
        await verify();
        const legacy = compactRows(
            rows.filter((row) => row.deletedAt === null && Number(row.fields.date) >= since),
            true
        );
        if (!legacy.packed) {
            throw new Error("Missing recent rows");
        }
        await t.run((ctx) =>
            ctx.db.replace(window._id, {
                packed: legacy.packed ?? null,
                since: window.since,
                through: window.through,
                userId: window.userId,
            })
        );
        await verify();
        await push(t, owner, [purchase("late", since)]);
        await settle(t);
        await t.run((ctx) =>
            ctx.db.patch(window._id, {
                complete: true,
                through: window.through,
                packed: window.packed,
            })
        );
        await verify();
    });

    it("serves closed months as home history, then rebuilds it after an unsettled move", async () => {
        const now = Date.UTC(2026, 11, 10);
        vi.setSystemTime(now);
        const t = harness();
        const owner = await seedProUser(t);
        const client = authenticatedAs(t, owner);
        const cutoff = ledgerCutoff(now, 13);
        const until = ledgerCutoff(now, 2);
        const entry = transactionEntry();
        const purchase = (localId: string, date: number, income: boolean, amount: number): TransactionArm => ({
            ...entry,
            deletedAt: null,
            fields: {
                ...entry.fields,
                accountId: "cash",
                amount,
                amountUsd: null,
                currency: "USD",
                date,
                day: date,
                income,
                month: date,
                note: localId,
                recurringType: 0,
            },
            localId,
            restoredAt: undefined,
            updatedAt: 100,
        });
        // Five per month, all mid-month and in one currency, so each closed month folds into a single flow.
        const closed = Array.from({ length: 40 }, (_, index) => {
            const month = Math.floor(index / 5);
            return purchase(
                `closed-${index}`,
                Date.UTC(2025, 10 + month, 10 + (index % 5)),
                index % 2 === 1,
                10 * (1 + (index % 5)) + 0.25 * month
            );
        });
        const recentRows = Array.from({ length: 7 }, (_, index) =>
            purchase(`recent-${index}`, Date.UTC(2026, 11, 2 + index), index % 3 === 0, 5 + index + 0.5)
        );
        const gone: TransactionArm = { ...purchase("gone", Date.UTC(2026, 0, 15), false, 3.5), deletedAt: 500 };
        const beforeCutoff = purchase("before-cutoff", cutoff - 20 * DAY_MS, false, 4.5);
        await push(t, owner, [holder("cash", "USD"), ...closed, ...recentRows, gone, beforeCutoff]);
        await client.mutation(api.ledgerCells.build, {});
        await settle(t);

        const tables = [...SYNCED_TABLES];
        const args = { home: true, since: cutoff, tables };
        const home = (await client.query(api.sync.bootstrap, args))?.recent;
        if (!home?.history || home.through === undefined) {
            throw new Error("Missing home history or watermark");
        }
        const flows = (history: HomeHistory) =>
            history.flows
                .toSorted((a, b) => a.first - b.first)
                .map(({ accountId, first, income, spent }) => ({
                    accountId,
                    month: new Date(first).getUTCMonth(),
                    income,
                    spent,
                }));
        const expected = Array.from({ length: 8 }, (_, i) => {
            const odd = 60 + 0.5 * i;
            const even = 90 + 0.75 * i;
            return { accountId: "cash", month: (10 + i) % 12, income: i % 2 ? even : odd, spent: i % 2 ? odd : even };
        });
        expect(home.history).toMatchObject({ since: cutoff, until });
        expect(home.since).toBe(until);
        expect(flows(home.history)).toStrictEqual(expected);

        const ids = (rows: readonly PulledRow[]) =>
            rows
                .filter((row) => row.table === "transactions")
                .map((row) => row.localId)
                .sort();
        const seed = expandPage(home).rows;
        expect(ids(seed)).toStrictEqual(recentRows.map((row) => row.localId).sort());

        const plain = (await client.query(api.sync.bootstrap, { since: cutoff, tables }))?.recent;
        if (!plain) {
            throw new Error("Missing plain window");
        }
        expect(plain.history).toBeUndefined();
        expect(plain.since).toBe(cutoff);
        expect(ids(expandPage(plain).rows)).toStrictEqual([...closed, ...recentRows].map((row) => row.localId).sort());

        const pull = async (seeded?: PullSinceArgs["seeded"]) => {
            const answer = await client.query(api.sync.pullSinceV2, {
                compact: true,
                cursor: 0,
                tables,
                ...(seeded && { seeded }),
            });
            if (!answer || answer.hasMore) {
                throw new Error("Expected one complete page");
            }
            return expandPage(answer).rows;
        };
        const rest = await pull({ since: home.since, tables, through: home.through });
        expect([...seed, ...rest].sort((a, b) => a.seq - b.seq)).toStrictEqual(await pull());
        expect(rest.find((row) => row.localId === "gone")?.deletedAt).toBe(500);
        expect(ids(rest)).toContain("before-cutoff");

        const movedDate = Date.UTC(2026, 11, 9);
        const moved = purchase("closed-16", movedDate, false, 20.75);
        await push(t, owner, [{ ...moved, updatedAt: 101 }]);
        await expect(client.query(api.sync.bootstrap, args)).resolves.toMatchObject({ recent: null });
        expect((await pull()).find((row) => row.localId === moved.localId)?.fields.date).toBe(movedDate);
        await settle(t);
        const after = (await client.query(api.sync.bootstrap, args))?.recent;
        if (!after?.history) {
            throw new Error("Missing recomputed home history");
        }
        expect(ids(expandPage(after).rows)).toStrictEqual(
            [moved.localId, ...recentRows.map((row) => row.localId)].sort()
        );
        expect(flows(after.history)).toStrictEqual(
            expected.map((flow, i) => (i === 3 ? { ...flow, spent: flow.spent - 20.75 } : flow))
        );
    });
});
