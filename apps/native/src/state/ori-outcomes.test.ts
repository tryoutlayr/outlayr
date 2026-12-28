import { incomingWins } from "@outlayr/backend/confect/lib/syncTables";
import { generateSchedule } from "@outlayr/money/installments";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { accountsRepo, getAccountById } from "@/data/accounts-core";
import { replaceLocalFromAccount } from "@/data/adoption-engine-core";
import { categoriesRepo } from "@/data/categories-core";
import { NO_PENDING_DELETES } from "@/data/deletion-plan";
import { completeAdoption, markAdopted } from "@/data/ledger-adoption";
import { layOver, outcomesArrived, recordOutcomes, unsentOutcomes } from "@/data/ori-outcomes-core";
import type { OriOutcome } from "@/data/ori-outcomes-core";
import { readOriPlanLedger } from "@/data/ori-plan-ledger";
import { applyPulledRows, drainOutbox } from "@/data/sync-engine-core";
import type { PulledRow } from "@/data/sync-engine-core";
import { setSyncEnabled } from "@/data/sync-outbox-core";
import { SYNCED_TABLES } from "@/data/sync-tables";
import type { Database } from "@/db/client";
import { oriOutcomes } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { transaction } from "@/db/transaction";
import { DEFAULT_INSIGHTS_CALENDAR } from "@/domain/insights";
import { RESUME_ADOPTION } from "@/domain/ledger-adoption";
import { draftRows, draftSave } from "@/domain/ori-draft";
import { resolveOriPlan } from "@/domain/ori-plan";
import type { PlanStep } from "@/lib/cloud-ai";

import { commitEntry } from "./entry-commit";
import type { EntryDraft } from "./entry-commit";
import { importScannedOrders, placeOrder } from "./installment-orders";
import { leavingGuest, replyEnded, replyStarted, sendOutcomes, settleOutcomes } from "./ori-outcomes";
import { saveOriPlan, undoOriPlan } from "./ori-plan";
import type { OriPlanSource } from "./ori-plan-source";
import { undoSavedChange } from "./saved-entry-undo";

vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => undefined,
}));
vi.mock("@/data/profile-ledger-files", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/profile-ledger-files")>()),
    profileLedgerIds: () => [],
}));
vi.mock("@/lib/subscription-reminder-sync", () => ({ syncSubscriptionReminders: () => Effect.void }));
// Personal is the ledger of every other test here, and no one erases a chat.
vi.mock("@/data/profile-registry", () => ({ profileRegistry: () => mockRegistry }));
vi.mock("./surfaces-commands", () => ({ rearmInstallmentReminders: () => undefined }));
vi.mock<Partial<typeof import("@/lib/auth-client")>>(import("@/lib/auth-client"), () => ({
    authClient: null,
    storedCookie: () => mockSession.cookie,
}));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudMutation: (_mutation: unknown, args: Report | { guestId: string }) =>
        "guestId" in args ? Effect.try(() => mockRemoveGuest(args.guestId)) : Effect.sync(() => mockServer(args)),
    connectedUserId: () => mockSession.userId,
    isCloudAccount: () => !mockSession.guest,
    reachableUserId: () => (mockSession.online ? mockSession.userId : null),
}));

interface Report {
    outcomes: readonly OriOutcome[];
    threadId: string;
}

const mockSession: { cookie: string; guest: boolean; online: boolean; userId: string | null } = {
    cookie: "session",
    guest: false,
    online: false,
    userId: "ana",
};
const mockRegistry = transactionalDatabase();
const mockServer = vi.fn<(report: Report) => "gone" | "recorded" | "unknown">();

const mockRemoveGuest = vi.fn<(guestId: string) => null>();

const run = Effect.runPromise;
const NOW = new Date(Date.UTC(2026, 11, 24, 15));
const TODAY = "2026-12-24";
const MINUTE = 60_000;
const CHAT = { threadId: "thread-1", userId: "ana" };

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    Object.assign(mockSession, { cookie: "session", guest: false, online: false, userId: "ana" });
    mockServer.mockReset().mockReturnValue("recorded");
    mockRemoveGuest.mockReset().mockReturnValue(null);
});

afterEach(() => {
    vi.useRealTimers();
});

/** Two phones of one person that share a server, and the accounts they both have. */
async function twoPhones() {
    const server = new Map<string, PulledRow>();
    const phone = async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        await run(setSyncEnabled(db, true));
        return db;
    };
    const [one, two] = [await phone(), await phone()];
    const sync = async () => {
        for (const db of [one, two, one]) {
            await run(
                drainOutbox(db, ({ deviceId, rows }) =>
                    Effect.sync(() => {
                        for (const row of rows) {
                            const key = `${row.table} ${row.localId}`;
                            if (incomingWins({ ...row, deviceId }, server.get(key) ?? null)) {
                                server.set(key, { ...row, deviceId, seq: 1 });
                            }
                        }
                        return { accepted: rows.length, nextSeq: 1, skipped: 0 };
                    })
                )
            );
            await run(applyPulledRows(db, { cursor: 1, rows: [...server.values()] }));
        }
    };
    const account = (name: string, over = {}) =>
        run(accountsRepo.create(one, { currency: "USD", initialBalance: 1000, name, ...over }));
    const bank = await account("Banesco");
    const wallet = await account("Zinli");
    const ana = await account("Ana", { initialBalance: 0, kind: "person" });
    const card = await account("Cashea", { initialBalance: 0, kind: "liability" });
    await account("Car loan", {
        initialBalance: -9000,
        initialBalanceDate: new Date(Date.UTC(2026, 11, 1, 12)),
        interestRate: 0.12,
        kind: "liability",
        loanFirstDue: new Date(Date.UTC(2026, 11, 15, 12)),
        loanFromAccountId: bank,
        loanPayment: 320,
        loanPrincipal: 12_000,
        loanTermMonths: 60,
        paymentDay: 15,
    });
    const food = await run(categoriesRepo.create(one, { color: "#888888", icon: "tag", income: false, name: "Food" }));
    await sync();
    return { ana, bank, card, food, one, sync, two, wallet };
}

/** The live rows that hold money, by table. A new category keeps an id of its own on each phone. */
const liveRows = (db: Database) =>
    Object.fromEntries(
        SYNCED_TABLES.filter((table) => table !== "appMeta" && table !== "categories").map((table) => [
            table,
            db
                .all<{ id: string }>(sql`SELECT id FROM ${sql.identifier(table)} WHERE deletedAt IS NULL ORDER BY id`)
                .map(({ id }) => id),
        ])
    );

const readingOf = (db: Database, steps: readonly PlanStep[]) =>
    resolveOriPlan({
        calendar: DEFAULT_INSIGHTS_CALENDAR,
        context: {
            accounts: db.all(sql`SELECT id, name, currency FROM accounts WHERE kind = 'asset'`),
            categories: db
                .all<{ id: string }>(sql`SELECT id FROM categories WHERE name = 'Food'`)
                .map(({ id }) => ({ id, income: false, name: "Food" })),
            currency: "USD",
        },
        language: "en",
        ledger: readOriPlanLedger(db, NOW, NO_PENDING_DELETES),
        locked: false,
        now: NOW,
        plan: [...steps],
    });

/** Saves the steps as the changes "0", "1"… of the chat, or as the ones `source` says. */
function savePlan(db: Database, steps: readonly PlanStep[], source?: OriPlanSource["changes"]) {
    const { rows } = readingOf(db, steps);
    const writes = rows.flatMap(({ write }) => (write === null ? [] : [write]));
    expect(rows.map(({ problem }) => problem)).toStrictEqual(rows.map(() => null));
    return run(
        saveOriPlan(db, writes, false, undefined, {
            changes: source ?? writes.map((_, index) => [String(index)]),
            chat: CHAT,
        })
    );
}

const FIND = {
    accountName: null,
    amount: null,
    categoryName: null,
    kind: "entry",
    matching: "Lunch",
    period: null,
    pick: "one",
} as const;
const SET = {
    accountName: null,
    amount: null,
    categoryName: null,
    currency: null,
    date: null,
    details: null,
    merchant: null,
} as const;

const setLunch = (set: Partial<Extract<PlanStep, { do: "edit" }>["set"]>): PlanStep => ({
    do: "edit",
    find: { ...FIND },
    set: { ...SET, ...set },
});
const LUNCH: PlanStep = {
    do: "add",
    draft: {
        accountName: "Banesco",
        amount: 7,
        categoryName: "Food",
        currency: null,
        date: TODAY,
        details: null,
        domain: null,
        income: false,
        kind: "entry",
        merchant: "Lunch",
        recurrence: null,
    },
};
const LIMIT: PlanStep = { amount: 300, categoryName: "Food", currency: null, do: "budget", unit: null };

const EVERY_KIND: PlanStep[] = [
    LUNCH,
    {
        do: "add",
        draft: {
            amount: 40,
            currency: null,
            date: TODAY,
            details: null,
            fromAccountName: "Banesco",
            kind: "transfer",
            toAccountName: "Zinli",
        },
    },
    LIMIT,
    { ...LIMIT, amount: 900, categoryName: null },
    {
        accountName: "Banesco",
        amount: 2000,
        currency: null,
        date: "2027-06-01",
        do: "goal",
        how: "add",
        matching: null,
        name: "Trip",
    },
    {
        accountName: "Banesco",
        amount: 50,
        categoryName: null,
        currency: null,
        date: TODAY,
        details: null,
        do: "debt",
        person: "Ana",
        verb: "lent",
    },
    {
        accountName: null,
        amount: 25,
        categoryName: null,
        currency: null,
        date: TODAY,
        details: null,
        do: "debt",
        person: "Luis",
        verb: "lent",
    },
    { accountName: null, amount: null, currency: null, date: TODAY, do: "payment", matching: "car" },
    {
        accountName: "Banesco",
        amount: 1500,
        currency: null,
        date: null,
        do: "payday",
        name: null,
        pattern: { first: 31, kind: "twice", second: 15 },
    },
    {
        amount: 60,
        currency: null,
        do: "account",
        how: "add",
        isCredit: false,
        matching: null,
        name: "Wise",
    },
];

const DRAFT: EntryDraft = {
    accountId: null,
    amount: 90,
    categoryId: null,
    currency: "USD",
    date: NOW,
    details: null,
    income: false,
    merchant: "Farmatodo",
    schedule: null,
};
const CHANGE = { changeId: "change-1", chat: CHAT };

const saved = (db: Database) => unsentOutcomes(db, CHAT).map(({ changeId, outcome }) => [changeId, outcome]);

const CAR_LOAN = {
    initialBalance: -9000,
    initialBalanceDate: new Date(Date.UTC(2026, 11, 1, 12)),
    interestRate: 0.12,
    kind: "liability",
    loanPayment: 320,
    loanPrincipal: 12_000,
    loanTermMonths: 60,
} as const;

/** The options of one change as the screen lists them, and the save of the one with that name. */
function pickedOn(db: Database, step: PlanStep, name: string) {
    const change = {
        before: null,
        changed: null,
        fields: null,
        id: "pay",
        key: "pay",
        quotes: null,
        receipt: null,
        step,
        touched: false,
        turn: "turn",
    };
    const rows = draftRows({
        bases: new Map(),
        brands: new Map(),
        photos: new Set(),
        reading: readingOf(db, [step]),
        reviewed: new Map(),
        waiting: [change],
    });
    const keys = new Map(rows.map(({ row }) => [row.name, row.key]));
    const { changes, writes } = draftSave(rows, new Map([[keys.get(name) ?? "", true]]));
    expect(writes).toHaveLength(1);
    return { keys, save: () => run(saveOriPlan(db, writes, false, undefined, { changes, chat: CHAT })) };
}

describe("a payment that could be of several loans", () => {
    const PAY: PlanStep = {
        accountName: null,
        amount: null,
        currency: null,
        date: TODAY,
        do: "payment",
        matching: null,
    };
    /** A loan due before the others, on this phone only. */
    const earlierLoan = (db: Database, bank: string) =>
        run(
            accountsRepo.create(db, {
                ...CAR_LOAN,
                currency: "USD",
                loanFirstDue: new Date(Date.UTC(2026, 11, 5, 12)),
                loanFromAccountId: bank,
                name: "Moto loan",
                paymentDay: 5,
            })
        );
    const twoLoans = async () => {
        const phones = await twoPhones();
        await run(
            accountsRepo.create(phones.one, {
                ...CAR_LOAN,
                currency: "USD",
                loanFirstDue: new Date(Date.UTC(2026, 11, 20, 12)),
                loanFromAccountId: phones.bank,
                name: "Boat loan",
                paymentDay: 20,
            })
        );
        await phones.sync();
        return phones;
    };

    it("is paid once when both phones picked the same one, whatever else each of them lists", async () => {
        const { bank, one, sync, two } = await twoLoans();
        const before = liveRows(one).transfers?.length ?? 0;
        await earlierLoan(two, bank);
        await pickedOn(one, PAY, "Car loan").save();
        await pickedOn(two, PAY, "Car loan").save();
        await sync();

        expect(liveRows(one).transfers).toHaveLength(before + 1);
        expect(liveRows(two).transfers).toStrictEqual(liveRows(one).transfers);
    });

    it("keeps both when each phone picked another one", async () => {
        const { one, sync, two } = await twoLoans();
        const before = liveRows(one).transfers?.length ?? 0;
        await pickedOn(one, PAY, "Car loan").save();
        await pickedOn(two, PAY, "Boat loan").save();
        await sync();

        expect(liveRows(one).transfers).toHaveLength(before + 2);
        expect(liveRows(two).transfers).toStrictEqual(liveRows(one).transfers);
    });

    it("keeps the tick on its loan when another one appears above it", async () => {
        const { bank, two } = await twoLoans();
        const { keys } = pickedOn(two, PAY, "Car loan");
        await earlierLoan(two, bank);

        expect(pickedOn(two, PAY, "Car loan").keys.get("Car loan")).toBe(keys.get("Car loan"));
    });
});

describe("a change saved on two phones that had not synced", () => {
    it("adds each kind of row once, whichever phone it was saved on", async () => {
        const { one, sync, two } = await twoPhones();
        const before = liveRows(one);
        await savePlan(one, EVERY_KIND);
        const once = liveRows(one);
        // Every kind has to be in the plan, or this proves nothing about it.
        expect(
            Object.keys(once).filter((table) => (once[table]?.length ?? 0) > (before[table]?.length ?? 0))
        ).toStrictEqual(
            expect.arrayContaining(["accounts", "budgets", "mainBudget", "savingsGoals", "transactions", "transfers"])
        );

        await savePlan(two, EVERY_KIND);
        await sync();

        expect(liveRows(one)).toStrictEqual(once);
        expect(liveRows(two)).toStrictEqual(once);
    });

    it("adds an entry with its fee, its parts and what others owe of it once", async () => {
        const { ana, bank, food, one, sync, two } = await twoPhones();
        const save = (db: Database) =>
            run(
                commitEntry({
                    change: CHANGE,
                    db,
                    draft: {
                        ...DRAFT,
                        accountId: bank,
                        categoryId: food,
                        fee: () => ({ amount: null, categoryId: null, currency: "USD", note: "Fee", rate: 0.03 }),
                        schedule: { coefficient: 1, endDate: null, leadDays: null, type: RECURRING_TYPE.monthly },
                    },
                    shares: [{ amount: 30, personId: ana }],
                    source: "voice",
                    splits: {
                        allocations: [
                            { amount: 60, categoryId: food },
                            { amount: 30, categoryId: null },
                        ],
                        decimals: 2,
                    },
                })
            );
        await expect(save(one)).resolves.toMatchObject({ already: false });
        const once = liveRows(one);
        expect(once.transactions).toHaveLength(2);
        expect(once.transfers).toHaveLength(1);
        expect(once.transactionSplits).toHaveLength(2);

        await save(two);
        await sync();

        expect(liveRows(one)).toStrictEqual(once);
        expect(liveRows(two)).toStrictEqual(once);
    });

    it("adds a purchase in installments once, with what was paid of it", async () => {
        const { card, one, sync, two } = await twoPhones();
        const bought = new Date(Date.UTC(2026, 11, 1, 12));
        const save = (db: Database) =>
            run(
                commitEntry({
                    change: CHANGE,
                    db,
                    draft: { ...DRAFT, accountId: card, date: bought },
                    installments: (purchase) =>
                        placeOrder(
                            db,
                            {
                                installmentsPaidOutside: 2,
                                purchase: { ...purchase, accountId: card },
                                schedule: generateSchedule({
                                    amount: { total: 90 },
                                    count: 4,
                                    currency: "USD",
                                    interval: { every: 7, kind: "days" },
                                    purchaseDay: bought,
                                    upfront: 0,
                                }),
                            },
                            [1, 2].map((sequence) => ({ amount: sequence, sequence })),
                            { onFeesFailed: () => undefined, onOrdered: () => undefined },
                            "entry"
                        ),
                    source: "form",
                })
            );
        await expect(save(one)).resolves.toMatchObject({ already: false });
        const once = liveRows(one);
        expect(once.installmentPlans).toHaveLength(1);
        // Two paid outside the app and their two late fees, paid as well.
        expect(once.outsidePayments).toHaveLength(4);

        await save(two);
        await sync();

        expect(liveRows(one)).toStrictEqual(once);
        expect(liveRows(two)).toStrictEqual(once);
    });

    it("adds what was paid upfront once, and an undo takes it back on both", async () => {
        const { bank, card, one, sync, two } = await twoPhones();
        const before = liveRows(one);
        const save = (db: Database) =>
            run(
                commitEntry({
                    change: CHANGE,
                    db,
                    draft: { ...DRAFT, accountId: card },
                    installments: (purchase) =>
                        placeOrder(
                            db,
                            {
                                purchase: { ...purchase, accountId: card },
                                schedule: generateSchedule({
                                    amount: { total: 80 },
                                    count: 4,
                                    currency: "USD",
                                    interval: { every: 14, kind: "days" },
                                    purchaseDay: NOW,
                                    upfront: 10,
                                }),
                                upfront: {
                                    exchangeRate: null,
                                    exchangeRateType: null,
                                    fromAccountId: bank,
                                    fromAmount: 10,
                                    fromCurrency: "USD",
                                },
                            },
                            [],
                            { onFeesFailed: () => undefined, onOrdered: () => undefined },
                            "entry"
                        ),
                    source: "form",
                })
            );
        const first = await save(one);
        const once = liveRows(one);
        expect(once.transfers).toHaveLength(1);
        await save(two);
        await sync();
        expect(liveRows(one)).toStrictEqual(once);
        expect(liveRows(two)).toStrictEqual(once);

        if (first.kind === "failed") {
            throw new Error("Expected it saved");
        }
        await run(undoSavedChange(two, first.id, CHANGE));
        await sync();
        expect(liveRows(one).transfers).toStrictEqual(before.transfers);
        expect(liveRows(two).transfers).toStrictEqual(before.transfers);
    });

    describe("from a photo of several installment plans", () => {
        const plan = (name: string, amount: number, day = "10") => ({
            accountName: "Cashea",
            currency: "USD",
            name,
            provider: "Cashea",
            rows: [
                { amount, dueDate: `2026-12-${day}`, fee: 1, paid: true, sequence: 1 },
                { amount, dueDate: `2027-01-${day}`, fee: 0, paid: false, sequence: 2 },
            ],
        });
        const PLANS = [plan("Shoes", 20), plan("Phone", 45), plan("Lamp", 10)];
        const owed = (db: Database) =>
            db.all<{ amount: number; dueDate: number }>(
                sql`SELECT amount, dueDate FROM installments WHERE deletedAt IS NULL ORDER BY dueDate`
            );
        const importing = (db: Database, accountId: string, indexes: readonly number[], plans = PLANS) => {
            const account = getAccountById(db, accountId);
            if (account === null) {
                throw new Error("Expected the account");
            }
            return importScannedOrders({
                db,
                imports: plans.flatMap((item, index) =>
                    indexes.includes(index)
                        ? [{ account, fees: [{ amount: 1, sequence: 1 }], index, name: item.name, plan: item }]
                        : []
                ),
                onFeesFailed: () => undefined,
                onSaved: () => undefined,
                ori: { change: CHANGE, plans },
            });
        };

        it("adds each order once, with its late fee", async () => {
            const { card, one, sync, two } = await twoPhones();
            await run(importing(one, card, [0, 1]));
            const once = liveRows(one);
            expect(once.installmentPlans).toHaveLength(2);
            expect(once.transactions).toHaveLength(4);
            expect(saved(one)).toStrictEqual([["change-1", "saved"]]);

            await run(importing(two, card, [0, 1]));
            await sync();
            expect(liveRows(one)).toStrictEqual(once);
            expect(liveRows(two)).toStrictEqual(once);

            // Whichever of them is picked the next time.
            await run(importing(two, card, [2]));
            expect(liveRows(two)).toStrictEqual(once);
        });

        it("tells two orders of one shop apart by what they are, not by where the photo was read from", async () => {
            const [early, late] = [plan("Shoes", 20), plan("Shoes", 20, "24")];
            const paid = { ...early, rows: early.rows.map((row) => ({ ...row, paid: true })) };
            for (const read of [
                [early, late],
                [early, paid],
                [early, early],
            ]) {
                const { card, one, sync, two } = await twoPhones();
                await run(importing(one, card, [0, 1], read));
                await run(importing(two, card, [0, 1], read.toReversed()));
                const once = [liveRows(one), owed(one)];
                await sync();
                expect(once[1]).toHaveLength(4);
                expect([liveRows(one), owed(one)]).toStrictEqual(once);
                expect([liveRows(two), owed(two)]).toStrictEqual(once);
            }

            // Each phone keeps another of the two.
            const { card, one, sync, two } = await twoPhones();
            await run(importing(one, card, [0], [early, late]));
            await run(importing(two, card, [0], [late, early]));
            const both = [...owed(one), ...owed(two)].toSorted((left, right) => left.dueDate - right.dueDate);
            await sync();
            expect(owed(one)).toStrictEqual(both);
        });

        it("adds none and reports nothing when one of them fails", async () => {
            const { card, one } = await twoPhones();
            const before = liveRows(one);
            one.run(
                sql`CREATE TRIGGER refuse BEFORE INSERT ON transactions WHEN new.note = 'Phone' BEGIN SELECT RAISE(ABORT, 'full'); END`
            );
            const result = await Effect.runPromiseExit(importing(one, card, [0, 1]));

            expect(result._tag).toBe("Failure");
            expect(liveRows(one)).toStrictEqual(before);
            expect(saved(one)).toStrictEqual([]);
        });
    });

    it("stays undone when the other phone saves it later without having heard", async () => {
        const { one, sync, two } = await twoPhones();
        const before = liveRows(one);
        await run(undoOriPlan(one, await savePlan(one, [LUNCH])));
        vi.setSystemTime(NOW.getTime() + 5 * MINUTE);
        await savePlan(two, [LUNCH]);
        await sync();

        expect(liveRows(one)).toStrictEqual(before);
        expect(liveRows(two)).toStrictEqual(before);
    });

    it("is not entered again once its rows arrived, though no report of it did", async () => {
        const { one, sync, two } = await twoPhones();
        await savePlan(one, EVERY_KIND.slice(0, 2));
        await sync();
        const once = liveRows(one);

        const again = await savePlan(two, [...EVERY_KIND.slice(0, 2), LIMIT]);

        expect(again.already).toStrictEqual(["0", "1"]);
        const after = liveRows(two);
        expect(after.budgets).toHaveLength(1);
        expect({ ...after, budgets: [] }).toStrictEqual(once);
    });
});

describe("a change saved again on the same phone", () => {
    it("is not carried out once the server took its undo", async () => {
        const { one } = await twoPhones();
        await savePlan(one, [LUNCH]);
        const edit = () => savePlan(one, [setLunch({ amount: 9 })], [["edit"]]);
        await run(undoOriPlan(one, await edit()));
        mockSession.online = true;
        await run(sendOutcomes(one));
        expect(saved(one)).toStrictEqual([]);

        expect((await edit()).already).toStrictEqual(["edit"]);
        expect(one.all(sql`SELECT amount FROM transactions WHERE deletedAt IS NULL`)).toStrictEqual([{ amount: 7 }]);
    });

    it("is written once when its first report never arrived, and still reports its rows", async () => {
        const { bank, one } = await twoPhones();
        const save = () =>
            run(commitEntry({ change: CHANGE, db: one, draft: { ...DRAFT, accountId: bank }, source: "voice" }));
        const first = await save();
        const second = await save();

        expect(second).toStrictEqual({ ...first, already: true });
        expect(liveRows(one).transactions).toHaveLength(1);
        expect(saved(one)).toStrictEqual([["change-1", "saved"]]);
    });

    it("is not written after an undo that was not sent yet", async () => {
        const { bank, one } = await twoPhones();
        const save = () =>
            run(commitEntry({ change: CHANGE, db: one, draft: { ...DRAFT, accountId: bank }, source: "voice" }));
        const first = await save();
        if (first.kind === "failed") {
            throw new Error("Expected it saved");
        }
        await run(undoSavedChange(one, first.id, CHANGE));
        await save();

        expect(liveRows(one).transactions).toStrictEqual([]);
        expect(saved(one)).toStrictEqual([["change-1", "undone"]]);
    });

    it("leaves two equal entries alone when they come from no chat", async () => {
        const { bank, one } = await twoPhones();
        const save = () => run(commitEntry({ db: one, draft: { ...DRAFT, accountId: bank }, source: "voice" }));
        await save();
        await save();

        expect(liveRows(one).transactions).toHaveLength(2);
        expect(one.select().from(oriOutcomes).all()).toStrictEqual([]);
    });
});

describe("a write that joins several changes", () => {
    const BOTH = [["amount", "note"]];
    const steps = [setLunch({ amount: 9 }), setLunch({ details: "With Ana" })];
    const lunches = (db: Database) => db.all(sql`SELECT amount, details FROM transactions WHERE deletedAt IS NULL`);

    it("gives all of them the same outcome, on save and on undo", async () => {
        const { one } = await twoPhones();
        await savePlan(one, [LUNCH]);
        const done = await savePlan(one, steps, BOTH);
        expect(lunches(one)).toStrictEqual([{ amount: 9, details: "With Ana" }]);
        expect(saved(one)).toStrictEqual([
            ["0", "saved"],
            ["amount", "saved"],
            ["note", "saved"],
        ]);

        await run(undoOriPlan(one, done));

        expect(lunches(one)).toStrictEqual([{ amount: 7, details: null }]);
        expect(saved(one)).toStrictEqual([
            ["0", "saved"],
            ["amount", "undone"],
            ["note", "undone"],
        ]);
    });

    it("is refused once one of them was undone, and is built again from the rest", async () => {
        const { one } = await twoPhones();
        await savePlan(one, [LUNCH]);
        await run(undoOriPlan(one, await savePlan(one, [setLunch({ amount: 9 })], [["amount"]])));

        await expect(savePlan(one, steps, BOTH)).rejects.toMatchObject({ _tag: "OriPlanStale" });
        expect(lunches(one)).toStrictEqual([{ amount: 7, details: null }]);

        await savePlan(one, [setLunch({ details: "With Ana" })], [["note"]]);
        expect(lunches(one)).toStrictEqual([{ amount: 7, details: "With Ana" }]);
    });

    it("tells the screen what another phone saved when it is refused, or it would be refused for good", async () => {
        const { one, sync, two } = await twoPhones();
        await savePlan(one, [LIMIT], [["first"]]);
        await sync();

        await expect(savePlan(two, [{ ...LIMIT, amount: 200 }, LIMIT], [["first", "last"]])).rejects.toMatchObject({
            _tag: "OriPlanStale",
        });

        expect(saved(two)).toStrictEqual([["first", "saved"]]);
    });

    describe("two limits for one category", () => {
        const FIRST = { ...LIMIT, amount: 200 };
        const limits = (db: Database) => db.all(sql`SELECT amount FROM budgets WHERE deletedAt IS NULL`);
        const saveFirst = (db: Database) => savePlan(db, [FIRST], [["first"]]);
        const saveBoth = (db: Database) => savePlan(db, [FIRST, LIMIT], [["first", "last"]]);

        it.each(["before", "after"] as const)(
            "leave none once undone, when the other phone saved only the first one %s",
            async (when) => {
                const { one, sync, two } = await twoPhones();
                if (when === "before") {
                    await saveFirst(two);
                }
                vi.setSystemTime(NOW.getTime() + MINUTE);
                const both = await saveBoth(one);
                vi.setSystemTime(NOW.getTime() + 2 * MINUTE);
                await run(undoOriPlan(one, both));
                if (when === "after") {
                    vi.setSystemTime(NOW.getTime() + 3 * MINUTE);
                    await saveFirst(two);
                }
                await sync();

                expect(limits(one)).toStrictEqual([]);
                expect(limits(two)).toStrictEqual([]);
            }
        );

        it("leave none once undone, when the other phone saved them one after the other", async () => {
            const { one, sync, two } = await twoPhones();
            await saveFirst(two);
            await savePlan(two, [LIMIT], [["last"]]);
            await run(undoOriPlan(one, await saveBoth(one)));
            await sync();

            expect(limits(one)).toStrictEqual([]);
            expect(limits(two)).toStrictEqual([]);
        });
    });
});

describe("sending what became of the changes", () => {
    const report = (db: Database, outcome: OriOutcome["outcome"], chat = CHAT) =>
        run(recordOutcomes(db, chat, [{ changeId: "change-1", outcome, rowIds: ["row-1"] }]));

    it("keeps an undo made while the save was being sent", async () => {
        const db = transactionalDatabase();
        await report(db, "saved");
        const sent = unsentOutcomes(db, CHAT);
        await report(db, "undone");
        await run(outcomesArrived(db, CHAT, sent));

        expect(saved(db)).toStrictEqual([["change-1", "undone"]]);
    });

    it("keeps a report until the server has it, and never moves it back", async () => {
        const db = transactionalDatabase();
        await report(db, "undone");
        await report(db, "saved");
        await run(sendOutcomes(db));
        expect(saved(db)).toStrictEqual([["change-1", "undone"]]);

        mockSession.online = true;
        await run(sendOutcomes(db));
        expect(mockServer).toHaveBeenCalledOnce();
        expect(saved(db)).toStrictEqual([]);
    });

    it("never sends a save that is still being written, as it can fail", async () => {
        const db = transactionalDatabase();
        mockSession.online = true;
        const written = Promise.withResolvers<null>();
        const failing = Promise.withResolvers<null>();
        const save = Effect.runPromiseExit(
            transaction(
                db,
                Effect.gen(function* write() {
                    yield* recordOutcomes(db, CHAT, [{ changeId: "change-1", outcome: "saved", rowIds: ["row-1"] }]);
                    written.resolve(null);
                    yield* Effect.promise(() => failing.promise);
                    return yield* Effect.fail("full");
                }),
                String
            )
        );
        await written.promise;
        const sending = run(sendOutcomes(db));
        failing.resolve(null);
        await Promise.all([save, sending]);

        expect(mockServer).not.toHaveBeenCalled();
    });

    it("goes on past the ones the server never knew", async () => {
        const db = transactionalDatabase();
        const many = Array.from({ length: 200 }, (_, index) => ({
            changeId: `old-${index}`,
            outcome: "saved" as const,
        }));
        await run(recordOutcomes(db, CHAT, many));
        vi.setSystemTime(NOW.getTime() + 20 * MINUTE);
        await report(db, "saved");
        mockSession.online = true;
        mockServer.mockReturnValueOnce("unknown");
        await run(sendOutcomes(db));

        expect(mockServer.mock.lastCall?.[0].outcomes.map(({ changeId }) => changeId)).toStrictEqual(["change-1"]);
    });

    it("never sends or keeps the reports of another person who used this phone", async () => {
        const db = transactionalDatabase();
        await report(db, "saved");
        await report(db, "saved", { threadId: "thread-2", userId: "luis" });
        Object.assign(mockSession, { online: true, userId: "luis" });

        await run(settleOutcomes(db));

        expect(mockServer.mock.calls.map(([{ threadId }]) => threadId)).toStrictEqual(["thread-2"]);
        expect(db.select().from(oriOutcomes).all()).toMatchObject([{ userId: "luis" }]);
    });

    it("keeps the reports of who is signed in while their session is still being read", async () => {
        const db = transactionalDatabase();
        await report(db, "saved");
        mockSession.userId = null;
        await run(settleOutcomes(db));
        expect(saved(db)).toStrictEqual([["change-1", "saved"]]);

        mockSession.cookie = "";
        await run(settleOutcomes(db));
        expect(saved(db)).toStrictEqual([]);
    });

    describe("of a guest", () => {
        const GUEST = { ...CHAT, userId: "guest-1" };
        const asGuest = async () => {
            const db = transactionalDatabase();
            Object.assign(mockSession, { guest: true, userId: GUEST.userId });
            await run(settleOutcomes(db));
            await report(db, "saved", GUEST);
            return db;
        };
        const signIn = () => Object.assign(mockSession, { guest: false, online: true, userId: "ana" });
        const owners = (db: Database) =>
            db
                .select()
                .from(oriOutcomes)
                .all()
                .map(({ userId }) => userId);

        const noLedger = () => Effect.succeed({ cursor: 0, hasMore: false, rows: [] });
        const replaced = (db: Database) =>
            replaceLocalFromAccount(db, noLedger).pipe(Effect.andThen(markAdopted(db, "ana")));

        it("go out as the account they sign in to, though its ledger is never chosen", async () => {
            const db = await asGuest();
            signIn();
            // The server may still be moving the chat.
            mockServer.mockReturnValueOnce("gone");
            vi.setSystemTime(NOW.getTime() + 20 * MINUTE);
            await run(settleOutcomes(db));
            expect(owners(db)).toStrictEqual(["ana"]);
            expect(saved(db)).toStrictEqual([["change-1", "saved"]]);

            await run(settleOutcomes(db));
            expect(mockServer).toHaveBeenLastCalledWith({
                outcomes: [{ changeId: "change-1", outcome: "saved", rowIds: ["row-1"] }],
                threadId: CHAT.threadId,
            });
            expect(saved(db)).toStrictEqual([]);
        });

        it("are dropped with the ledger the account's replaces, and only that account erases the chats", async () => {
            const db = await asGuest();
            signIn();
            mockSession.online = false;
            await run(settleOutcomes(db));
            await run(leavingGuest(db, "ana", replaced(db)));
            expect(owners(db)).toStrictEqual([]);

            Object.assign(mockSession, { cookie: "", userId: null });
            await run(settleOutcomes(db));
            Object.assign(mockSession, { cookie: "session", online: true, userId: "luis" });
            await run(settleOutcomes(db));
            expect(mockRemoveGuest).not.toHaveBeenCalled();

            signIn();
            await run(settleOutcomes(db));
            await run(settleOutcomes(db));
            expect(mockRemoveGuest.mock.calls).toStrictEqual([["guest-1"]]);
        });

        it("keep their chats when the replacement failed and the ledger stayed", async () => {
            const db = await asGuest();
            signIn();
            await run(settleOutcomes(db));
            await Effect.runPromiseExit(leavingGuest(db, "ana", Effect.fail("offline")));
            await run(completeAdoption(db, null, RESUME_ADOPTION, "ana"));
            await run(settleOutcomes(db));

            expect(owners(db)).toStrictEqual(["ana"]);
            expect(mockRemoveGuest).not.toHaveBeenCalled();
        });

        it("are erased for each guest, though the server refuses one", async () => {
            const db = await asGuest();
            await run(leavingGuest(db, "ana", Effect.void));
            Object.assign(mockSession, { guest: true, userId: "guest-2" });
            await run(settleOutcomes(db));
            await run(leavingGuest(db, "ana", Effect.void));
            signIn();
            mockRemoveGuest.mockImplementationOnce(() => {
                throw new Error("Unauthenticated");
            });
            await run(settleOutcomes(db));
            await run(settleOutcomes(db));

            expect(mockRemoveGuest.mock.calls).toStrictEqual([["guest-1"], ["guest-2"], ["guest-1"]]);
        });

        it("are not given to whoever signs in after the guest signed out", async () => {
            const db = await asGuest();
            Object.assign(mockSession, { cookie: "", guest: false, userId: null });
            await run(settleOutcomes(db));
            signIn();
            await run(markAdopted(db, "ana"));
            await run(settleOutcomes(db));

            expect(mockServer).not.toHaveBeenCalled();
            expect(owners(db)).toStrictEqual([]);
        });
    });

    it("waits for the reply that proposed the change to end", async () => {
        const db = transactionalDatabase();
        mockSession.online = true;
        replyStarted(CHAT.threadId);
        await report(db, "saved");
        await run(sendOutcomes(db));
        expect(mockServer).not.toHaveBeenCalled();

        await run(replyEnded(db, CHAT.threadId));
        expect(mockServer).toHaveBeenCalledOnce();
    });

    it.each(["gone", "unknown"] as const)(
        "tries again after a %s only while a reply may still bring it",
        async (answer) => {
            const db = transactionalDatabase();
            mockSession.online = true;
            mockServer.mockReturnValue(answer);
            await report(db, "saved");
            await run(sendOutcomes(db));
            expect(saved(db)).toStrictEqual([["change-1", "saved"]]);

            vi.setSystemTime(NOW.getTime() + 20 * MINUTE);
            await run(sendOutcomes(db));
            expect(saved(db)).toStrictEqual([]);
        }
    );
});

describe("layOver", () => {
    it("shows an unsent undo over the server's save, and not an old save over its undo", () => {
        const server: OriOutcome[] = [
            { changeId: "b", outcome: "undone" },
            { changeId: "a", outcome: "saved", rowIds: ["row-a"] },
        ];
        expect(
            layOver(server, [
                { changeId: "a", outcome: "undone" },
                { changeId: "b", outcome: "saved" },
                { changeId: "c", outcome: "dropped" },
            ])
        ).toStrictEqual([
            { changeId: "c", outcome: "dropped" },
            { changeId: "b", outcome: "undone" },
            { changeId: "a", outcome: "undone", rowIds: ["row-a"] },
        ]);
    });
});
