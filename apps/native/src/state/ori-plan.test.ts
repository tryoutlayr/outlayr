import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { describe, expect, it, vi } from "vite-plus/test";

import { accountsRepo } from "@/data/accounts-core";
import { cardFeeFor } from "@/data/card-fees-core";
import { categoriesRepo } from "@/data/categories-core";
import { NO_PENDING_DELETES } from "@/data/deletion-plan";
import { expenseSharesOf, writeShares } from "@/data/expense-shares-core";
import { readOriPlanLedger } from "@/data/ori-plan-ledger";
import { splitsRepo } from "@/data/splits-core";
import { getTransactionById, transactionsRepo } from "@/data/transactions-core";
import type { TransactionInput } from "@/data/transactions-core";
import { transfersRepo } from "@/data/transfers-core";
import type { Database } from "@/db/client";
import { transactionalDatabase } from "@/db/test-database";
import { dictationWrites } from "@/domain/dictation";
import { DEFAULT_INSIGHTS_CALENDAR } from "@/domain/insights";
import { chosenWrites, filedRows, filingKey, resolveOriPlan, toggled } from "@/domain/ori-plan";
import type { PlanChoices, PlanRow } from "@/domain/ori-plan";
import type { EntryChange, EntryFind, PlanStep, VoiceDraft } from "@/lib/cloud-ai";

import { undoLedgerChange } from "./ledger-change";
import { saveOriPlan, undoOriPlan } from "./ori-plan";

vi.mock("@/lib/subscription-reminder-sync", () => ({ syncSubscriptionReminders: () => Effect.void }));
vi.mock("./surfaces-commands", () => ({ rearmInstallmentReminders: () => undefined }));

const NOW = new Date(Date.UTC(2026, 11, 24, 15));
const day = (date: number) => new Date(Date.UTC(2026, 11, date, 12));

const FIND: EntryFind = {
    accountName: null,
    amount: null,
    categoryName: null,
    kind: "entry",
    matching: null,
    period: null,
    pick: "one",
};
const SET: EntryChange = {
    accountName: null,
    amount: null,
    categoryName: null,
    currency: null,
    date: null,
    details: null,
    merchant: null,
};

const remove = (find: Partial<EntryFind>): PlanStep => ({ do: "delete", find: { ...FIND, ...find } });
const edit = (find: Partial<EntryFind>, set: Partial<EntryChange>): PlanStep => ({
    do: "edit",
    find: { ...FIND, ...find },
    set: { ...SET, ...set },
});
const add = (over: Partial<Extract<VoiceDraft, { kind: "entry" }>>): PlanStep => ({
    do: "add",
    draft: {
        accountName: null,
        amount: 5,
        categoryName: "Transport",
        currency: null,
        date: "2026-12-24",
        details: null,
        domain: null,
        income: false,
        kind: "entry",
        merchant: "Coffee",
        recurrence: null,
        ...over,
    },
});

const run = Effect.runPromise;
const NONE: PlanChoices = new Map();

async function setUp() {
    const db = transactionalDatabase({ foreignKeys: false });
    const bank = await run(accountsRepo.create(db, { currency: "USD", name: "Banesco" }));
    const wallet = await run(accountsRepo.create(db, { currency: "USD", name: "Zinli" }));
    const ana = await run(accountsRepo.create(db, { currency: "USD", kind: "person", name: "Ana" }));
    const transport = await run(
        categoriesRepo.create(db, { color: "#888888", icon: "car", income: false, name: "Transport" })
    );
    const food = await run(categoriesRepo.create(db, { color: "#888888", icon: "tag", income: false, name: "Food" }));
    const entry = (note: string, amount: number, date: number, over: Partial<TransactionInput> = {}) =>
        run(
            transactionsRepo.create(db, {
                accountId: bank,
                amount,
                categoryId: food,
                currency: "USD",
                date: day(date),
                details: null,
                income: false,
                note,
                ...over,
            })
        );
    const plan = (...steps: PlanStep[]) =>
        resolveOriPlan({
            calendar: DEFAULT_INSIGHTS_CALENDAR,
            context: {
                accounts: [
                    { currency: "USD", id: bank, name: "Banesco" },
                    { currency: "USD", id: wallet, name: "Zinli" },
                ],
                categories: [
                    { id: transport, income: false, name: "Transport" },
                    { id: food, income: false, name: "Food" },
                ],
                currency: "USD",
            },
            language: "en",
            ledger: readOriPlanLedger(db, NOW, NO_PENDING_DELETES),
            locked: false,
            now: NOW,
            plan: steps,
        }).rows;
    return { ana, bank, db, entry, food, plan, transport, wallet };
}

/** What each row would write, or why it would not. */
const read = (rows: readonly PlanRow[]) => rows.map((row) => row.problem?.kind ?? row.key);

const live = (db: Database) =>
    db.all<{ amount: number; note: string }>(
        sql`SELECT note, amount FROM transactions WHERE deletedAt IS NULL ORDER BY note, amount`
    );

describe("a plan read against the ledger", () => {
    // A step that is left out of every row would stay waiting, and be offered again once the rest is saved.
    it("says which steps a row carries out, the ones that went into it included", async () => {
        const { entry, plan } = await setUp();
        await entry("Taxi", 10, 20);
        await entry("Lunch", 7, 20);
        const limit = (amount: number): PlanStep => ({
            amount,
            categoryName: "Food",
            currency: null,
            do: "budget",
            unit: null,
        });
        const rows = plan(
            edit({ matching: "Taxi" }, { amount: 12 }),
            remove({ matching: "Lunch" }),
            limit(100),
            edit({ matching: "Taxi" }, { date: "2026-12-19" }),
            edit({ matching: "Lunch" }, { amount: 8 }),
            limit(200)
        );
        expect(rows.map(({ steps, write }) => [write?.do, steps])).toStrictEqual([
            ["edit", [0, 3]],
            ["delete", [4, 1]],
            ["budget", [2, 5]],
        ]);
    });

    it("deletes only what was named, never the fee or the loan that belongs to another entry", async () => {
        const { ana, bank, db, entry, plan, wallet } = await setUp();
        const fee = { amount: null, categoryId: null, currency: "USD", note: "Uber fee", rate: 0.03 } as const;
        const old = await entry("Uber", 9, 2);
        const uber = await entry("Uber", 7, 20, { fee });
        await entry("Lunch", 7, 20);
        await run(writeShares(db, uber, [{ amount: 3, personId: ana }]));
        await run(
            transfersRepo.create(db, {
                date: day(21),
                exchangeRate: 1,
                exchangeRateType: null,
                fromAccountId: bank,
                fromAmount: 7,
                fromCurrency: "USD",
                note: "",
                toAccountId: wallet,
                toAmount: 7,
                toCurrency: "USD",
            })
        );
        const uberOnly = plan(remove({ matching: "úber", pick: "all" }));
        expect(read(uberOnly)).toStrictEqual([`delete:${uber}`, `delete:${old}`]);
        const range = { from: "2026-12-15", kind: "range", to: "2026-12-24" } as const;
        expect(read(plan(remove({ matching: "uber", period: range, pick: "all" })))).toStrictEqual([`delete:${uber}`]);
        expect(read(plan(remove({ categoryName: "Transport", pick: "all" })))).toStrictEqual(["notFound"]);
        expect(read(plan(remove({ accountName: "Mercantil", pick: "all" })))).toStrictEqual(["unknownAccount"]);
    });

    it("asks which one when several fit, and lets only one of them through", async () => {
        const { entry, plan } = await setUp();
        const first = await entry("Coffee", 3, 20);
        const second = await entry("Coffee", 4, 21);
        const rows = plan(remove({ matching: "coffee" }));
        expect(chosenWrites({ choices: NONE, rows })).toStrictEqual([]);
        const one = toggled(rows, new Map(), `delete:0:${first}`);
        const other = toggled(rows, one, `delete:0:${second}`);
        expect(
            chosenWrites({ choices: other, rows }).map((write) => ("item" in write ? write.item.id : null))
        ).toStrictEqual([second]);
        expect(read(plan(remove({ matching: "coffee", pick: "last" })))).toStrictEqual([`delete:${second}`]);
    });

    it("never lets a change sure of its entries decide which one another change meant", async () => {
        const { entry, plan } = await setUp();
        const first = await entry("Uber", 9, 20);
        const second = await entry("Uber", 13, 21);
        const rows = plan(
            edit({ matching: "uber" }, { amount: 18 }),
            edit({ matching: "uber", pick: "all" }, { details: "work" })
        );
        expect(
            chosenWrites({ choices: NONE, rows }).map((write) => (write.do === "edit" ? write.patch : null))
        ).toStrictEqual([{ details: "work" }, { details: "work" }]);
        const choices = toggled(rows, NONE, `edit:0:${first}`);
        expect(chosenWrites({ choices, rows })).toHaveLength(3);
        expect(chosenWrites({ choices: toggled(rows, choices, `edit:0:${second}`), rows })).toHaveLength(3);
    });

    it("finds nothing, not everything, for a word with no letters left", async () => {
        const { entry, plan } = await setUp();
        await entry("Lunch", 7, 20);
        expect(read(plan(remove({ matching: "\u0301", pick: "all" })))).toStrictEqual(["notFound"]);
    });

    it("keeps the one left out when a correction takes away another with its name", async () => {
        const { plan } = await setUp();
        const uber = (amount: number) => add({ amount, merchant: "Uber" });
        const choices = toggled(plan(uber(9), uber(13)), NONE, "add:uber:13:0");
        expect(chosenWrites({ choices, rows: plan(uber(13)) })).toStrictEqual([]);
    });

    it("leaves an amount written in more than one place to be changed by hand", async () => {
        const { ana, db, entry, food, plan, transport } = await setUp();
        const market = await entry("Market", 30, 20);
        const allocations = [
            { amount: 10, categoryId: food },
            { amount: 20, categoryId: transport },
        ];
        await run(splitsRepo.writeSplit(db, market, 30, allocations, 2));
        const dinner = await entry("Dinner", 20, 20);
        await run(writeShares(db, dinner, [{ amount: 20, personId: ana }]));
        expect(read(plan(edit({ matching: "market" }, { amount: 40 })))).toStrictEqual(["byHand"]);
        expect(read(plan(edit({ matching: "market" }, { categoryName: "Food" })))).toStrictEqual(["byHand"]);
        expect(read(plan(edit({ matching: "dinner" }, { amount: 40 })))).toStrictEqual(["byHand"]);
        expect(read(plan(edit({ matching: "dinner" }, { details: "with Ana" })))).toStrictEqual([`edit:${dinner}`]);
    });
});

describe("a plan carried out", () => {
    it("changes what was said and nothing else on the entry", async () => {
        const { ana, bank, db, entry, plan, transport } = await setUp();
        const taxi = await entry("Taxi", 100, 20, {
            details: "airport",
            emoji: "🚕",
            fee: { amount: null, categoryId: null, currency: "USD", note: "Taxi fee", rate: 0.03 },
            onceRecurring: true,
            paidVia: "card",
            receipt: "kept",
            recurringType: RECURRING_TYPE.none,
            uncleared: true,
        });
        await run(writeShares(db, taxi, [{ amount: 40, personId: ana }]));
        const before = getTransactionById(db, taxi);
        const rows = plan(
            edit({ matching: "taxi" }, { categoryName: "Transport" }),
            edit({ matching: "taxi" }, { date: "2026-12-22" })
        );
        expect(read(rows)).toStrictEqual([`edit:${taxi}`]);
        await run(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false));
        const after = getTransactionById(db, taxi);
        expect(after).toStrictEqual({
            ...before,
            categoryId: transport,
            // Another day, same hour.
            date: day(22),
            day: after?.day,
            recurringAnchorDay: 22,
            updatedAt: after?.updatedAt,
        });
        expect(after?.day.getUTCDate()).toBe(22);
        expect(expenseSharesOf(db, taxi)).toStrictEqual([{ amount: 40, personId: ana }]);
        expect(cardFeeFor(db, taxi)).toMatchObject({ accountId: bank, feeRate: 0.03 });
    });

    it("writes amounts the currency can hold, and none that round to nothing", async () => {
        const { entry, plan } = await setUp();
        const taxi = await entry("Taxi", 12.45, 20);
        expect(read(plan(edit({ matching: "taxi" }, { amount: 0.001 })))).toStrictEqual(["incomplete"]);
        const rows = plan(edit({ matching: "taxi" }, { currency: "JPY" }));
        expect(chosenWrites({ choices: NONE, rows })).toMatchObject([{ patch: { amount: 12, currency: "JPY" } }]);
        const merged = plan(
            edit({ matching: "taxi" }, { amount: 20.7 }),
            edit({ matching: "taxi" }, { currency: "JPY" })
        );
        expect(read(merged)).toStrictEqual([`edit:${taxi}`]);
        expect(chosenWrites({ choices: NONE, rows: merged })).toMatchObject([{ patch: { amount: 21 } }]);
    });

    it("refuses to change a transfer that gained a fee since it was read", async () => {
        const { bank, db, plan, wallet } = await setUp();
        const transfer = {
            date: day(21),
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: bank,
            fromAmount: 100,
            fromCurrency: "USD",
            note: "",
            toAccountId: wallet,
            toAmount: 100,
            toCurrency: "USD",
        };
        const id = await run(transfersRepo.create(db, transfer));
        const rows = plan(edit({ kind: "transfer", pick: "last" }, { details: "rent" }));
        expect(read(rows)).toStrictEqual([`edit:${id}`]);
        await run(transfersRepo.update(db, id, { ...transfer, fees: { source: { amount: 3 } } }));
        const saved = await Effect.runPromiseExit(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false));
        expect(Exit.isFailure(saved)).toBe(true);
    });

    it("moves a percentage fee with the amount it is charged on", async () => {
        const { db, entry, plan } = await setUp();
        const fee = { amount: null, categoryId: null, currency: "USD", note: "Fee", rate: 0.1 } as const;
        const taxi = await entry("Taxi", 100, 20, { fee });
        await run(
            saveOriPlan(
                db,
                chosenWrites({ choices: NONE, rows: plan(edit({ matching: "taxi" }, { amount: 50 })) }),
                false
            )
        );
        expect(cardFeeFor(db, taxi)?.amount).toBe(5);
    });

    it("keeps the category picked for a new entry when the next sentence reads the plan again", async () => {
        const { db, plan, transport } = await setUp();
        const [row] = plan(add({ amount: 40, categoryName: null, merchant: "Workshop" }));
        if (row?.problem?.kind !== "needsCategory") {
            throw new Error("Expected a row to file");
        }
        const filings = new Map([[filingKey(row.problem.draft), { categoryId: transport, pendingCategory: null }]]);
        const corrected = plan(add({ amount: 45, categoryName: null, merchant: "Workshop" }), add({}));
        const rows = filedRows(corrected, filings);
        await run(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false));
        expect(
            db.all(sql`SELECT amount, categoryId FROM transactions WHERE note = 'Workshop' AND deletedAt IS NULL`)
        ).toStrictEqual([{ amount: 45, categoryId: transport }]);
    });

    it("rolls back the first dictated expense if the next insert fails, then undoes a retry as one change", async () => {
        const { db, plan } = await setUp();
        const drafts = plan(add({ accountName: "Zinli" }), add({ accountName: "Banesco", merchant: "Taxi" })).flatMap(
            ({ write }) => (write?.do === "add" && write.draft.kind === "entry" ? [{ original: write.draft }] : [])
        );
        const writes = dictationWrites(drafts);
        if (!writes) {
            throw new Error("Expected a complete dictation");
        }
        db.run(sql`CREATE TRIGGER fail_taxi BEFORE INSERT ON transactions WHEN NEW.note = 'Taxi'
            BEGIN SELECT RAISE(ABORT, 'full'); END`);
        expect(Exit.isFailure(await Effect.runPromiseExit(saveOriPlan(db, writes, false)))).toBe(true);
        expect(live(db)).toStrictEqual([]);
        db.run(sql`DROP TRIGGER fail_taxi`);
        const saved = await run(saveOriPlan(db, writes, false));
        expect(live(db)).toHaveLength(2);
        await run(undoOriPlan(db, saved));
        expect(live(db)).toStrictEqual([]);
    });

    it("writes nothing when one change can no longer be made, and undoes the whole of one that was", async () => {
        const { db, entry, plan } = await setUp();
        await entry("Taxi", 8, 20);
        const gone = await entry("Lunch", 12, 20);
        const rows = plan(
            add({ merchant: "Coffee" }),
            remove({ matching: "taxi" }),
            edit({ matching: "lunch" }, { amount: 15 })
        );
        const before = live(db);
        const { changes } = await run(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false));
        expect(live(db)).toStrictEqual([
            { amount: 5, note: "Coffee" },
            { amount: 15, note: "Lunch" },
        ]);
        await run(undoLedgerChange(db, changes));
        expect(live(db)).toStrictEqual(before);

        await run(transactionsRepo.remove(db, gone));
        const left = live(db);
        const lunchDeleted = plan(add({ merchant: "Coffee" }), remove({ matching: "taxi" }));
        for (const late of [rows, [...lunchDeleted, ...rows.slice(2)]]) {
            const failed = await Effect.runPromiseExit(
                saveOriPlan(db, chosenWrites({ choices: NONE, rows: late }), false)
            );
            expect(Exit.isFailure(failed)).toBe(true);
            expect(live(db)).toStrictEqual(left);
        }
    });
});
