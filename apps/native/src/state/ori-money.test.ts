import { generateSchedule } from "@outlayr/money/installments";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { describe, expect, it, vi } from "vite-plus/test";

import { settledBalanceAt } from "@/data/accounts";
import { accountsRepo, getAccountById } from "@/data/accounts-core";
import { categoriesRepo } from "@/data/categories-core";
import { NO_PENDING_DELETES } from "@/data/deletion-plan";
import { installmentsRepo } from "@/data/installments-core";
import { readOriPlanLedger } from "@/data/ori-plan-ledger";
import { loadValuationIn } from "@/data/valuation-source";
import type { Database } from "@/db/client";
import { transactionalDatabase } from "@/db/test-database";
import { DEFAULT_INSIGHTS_CALENDAR } from "@/domain/insights";
import { chosenWrites, resolveOriPlan, standingChoices, toggled } from "@/domain/ori-plan";
import type { PlanChoices, PlanRow } from "@/domain/ori-plan";
import type { BudgetStep, DebtStep, GoalStep, PaydayStep, PaymentStep, PlanStep } from "@/lib/cloud-ai";

import { saveOriPlan, undoOriPlan } from "./ori-plan";

vi.mock("@/lib/joined-profiles", () => ({ activeLedgerIsJoined: () => false }));
vi.mock("@/lib/subscription-reminder-sync", () => ({ syncSubscriptionReminders: () => Effect.void }));
vi.mock("./surfaces-commands", () => ({ rearmInstallmentReminders: () => undefined }));

const NOW = new Date(Date.UTC(2026, 11, 24, 15));
const TODAY = "2026-12-24";

const budget = (over: Partial<BudgetStep>): PlanStep => ({
    amount: 300,
    categoryName: null,
    currency: null,
    do: "budget",
    unit: null,
    ...over,
});
const goal = (over: Partial<GoalStep>): PlanStep => ({
    accountName: null,
    amount: null,
    currency: null,
    date: null,
    do: "goal",
    how: "add",
    matching: null,
    name: null,
    ...over,
});
const debt = (over: Partial<DebtStep>): PlanStep => ({
    accountName: null,
    amount: 50,
    categoryName: null,
    currency: null,
    date: TODAY,
    details: null,
    do: "debt",
    person: "Ana",
    verb: "lent",
    ...over,
});
const payment = (over: Partial<PaymentStep>): PlanStep => ({
    accountName: null,
    amount: null,
    currency: null,
    date: TODAY,
    do: "payment",
    matching: null,
    ...over,
});
const payday = (over: Partial<PaydayStep>): PlanStep => ({
    accountName: "Banesco",
    amount: 1500,
    currency: null,
    date: null,
    do: "payday",
    name: null,
    pattern: { first: 31, kind: "twice", second: 15 },
    ...over,
});

const run = Effect.runPromise;
const NONE: PlanChoices = new Map();

async function setUp() {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const db = transactionalDatabase({ foreignKeys: false });
    const bank = await run(accountsRepo.create(db, { currency: "USD", initialBalance: 1000, name: "Banesco" }));
    const wallet = await run(accountsRepo.create(db, { currency: "USD", initialBalance: 100, name: "Zinli" }));
    const euros = await run(accountsRepo.create(db, { currency: "EUR", initialBalance: 100, name: "Wise" }));
    const category = (name: string, icon: string) =>
        run(categoriesRepo.create(db, { color: "#888888", icon, income: false, name }));
    const food = await category("Food", "tag");
    const transport = await category("Transport", "car");
    const plan = (steps: PlanStep[], locked = false) =>
        resolveOriPlan({
            calendar: DEFAULT_INSIGHTS_CALENDAR,
            context: { accounts: [], categories: [], currency: "USD" },
            language: "en",
            ledger: readOriPlanLedger(db, NOW, NO_PENDING_DELETES),
            locked,
            now: NOW,
            plan: steps,
        }).rows;
    const save = (rows: readonly PlanRow[], choices = NONE) =>
        run(saveOriPlan(db, chosenWrites({ choices, rows }), false));
    return { bank, db, euros, food, plan, save, transport, wallet };
}

const problems = (rows: readonly PlanRow[]) => rows.map((row) => row.problem?.kind ?? null);

const budgetsIn = (db: Database) =>
    db.all(sql`SELECT categoryId, amount, type FROM budgets WHERE deletedAt IS NULL ORDER BY amount`);
const goalsIn = (db: Database) =>
    db.all(sql`SELECT name, targetAmount, startAmount, accountId FROM savingsGoals WHERE deletedAt IS NULL`);

async function balanceOf(db: Database, id: string) {
    const account = getAccountById(db, id);
    if (account === null) {
        throw new Error("Expected an account");
    }
    const valuation = await run(loadValuationIn(db, account.currency));
    return (await run(settledBalanceAt(db, account, valuation, new Date(NOW.getTime() + 60_000)))).value;
}

const personNamed = (db: Database, name: string) =>
    db.all<{ id: string }>(sql`SELECT id FROM accounts WHERE kind = 'person' AND name = ${name} AND deletedAt IS NULL`);

const carLoan = (db: Database, bank: string, owed: number) =>
    run(
        accountsRepo.create(db, {
            currency: "USD",
            initialBalance: -owed,
            initialBalanceDate: new Date(Date.UTC(2026, 11, 1, 12)),
            interestRate: 0.12,
            kind: "liability",
            loanFirstDue: new Date(Date.UTC(2026, 11, 15, 12)),
            loanFromAccountId: bank,
            loanPayment: 320,
            loanPrincipal: 12_000,
            loanTermMonths: 60,
            name: "Car loan",
            paymentDay: 15,
        })
    );

describe("budgets and goals Ori sets", () => {
    it("changes the limit there is, and undo brings back one it took away", async () => {
        const { db, food, plan, save, transport } = await setUp();
        await save(plan([budget({ categoryName: "food" }), budget({ amount: 80, categoryName: "Transport" })]));
        const before = budgetsIn(db);
        expect(before).toStrictEqual([
            { amount: 80, categoryId: transport, type: RECURRING_TYPE.monthly },
            { amount: 300, categoryId: food, type: RECURRING_TYPE.monthly },
        ]);
        expect(problems(plan([budget({ categoryName: "Food" })]))).toStrictEqual(["same"]);

        const done = await save(
            plan([budget({ amount: null, categoryName: "Food" }), budget({ amount: 90, categoryName: "Transport" })])
        );
        expect(budgetsIn(db)).toStrictEqual([{ amount: 90, categoryId: transport, type: RECURRING_TYPE.monthly }]);
        await run(undoOriPlan(db, done));
        expect(budgetsIn(db)).toStrictEqual(before);
        // The deleted row stays deleted, or a device that already heard about it would delete the budget again.
        expect(
            db.all(sql`SELECT COUNT(*) AS gone FROM budgets WHERE deletedAt IS NOT NULL AND amount = 0`)
        ).toStrictEqual([{ gone: 1 }]);
    });

    it("keeps a limit set after the delete instead of adding a second one on undo", async () => {
        const { db, food, plan, save } = await setUp();
        await save(plan([budget({ categoryName: "Food" }), budget({ amount: 900 })]));
        const done = await save(plan([budget({ amount: null, categoryName: "Food" }), budget({ amount: null })]));
        await save(plan([budget({ amount: 50, categoryName: "Food" }), budget({ amount: 700 })]));
        await run(undoOriPlan(db, done));
        expect(budgetsIn(db)).toStrictEqual([{ amount: 50, categoryId: food, type: RECURRING_TYPE.monthly }]);
        expect(db.all(sql`SELECT amount FROM mainBudget WHERE deletedAt IS NULL`)).toStrictEqual([{ amount: 700 }]);
    });

    it("measures a goal from what its account holds, and undo brings back a deleted one", async () => {
        const { bank, db, plan, save } = await setUp();
        const trip = { accountName: "Banesco", amount: 2000, date: "2027-06-01", name: "Trip" };
        expect(problems(plan([goal({ ...trip, accountName: null })]))).toStrictEqual(["needsAccount"]);
        expect(problems(plan([goal({ ...trip, date: TODAY })]))).toStrictEqual(["needsDate"]);
        expect(problems(plan([goal({ ...trip, currency: "EUR" })]))).toStrictEqual(["otherCurrency"]);
        await save(plan([goal(trip)]));
        const before = goalsIn(db);
        expect(before).toStrictEqual([{ accountId: bank, name: "Trip", startAmount: 1000, targetAmount: 2000 }]);

        const done = await save(plan([goal({ how: "delete", matching: "trip" })]));
        expect(goalsIn(db)).toStrictEqual([]);
        await run(undoOriPlan(db, done));
        expect(goalsIn(db)).toStrictEqual(before);
    });

    it("keeps both changes said about one goal", async () => {
        const { bank, db, plan, save } = await setUp();
        const trip = { accountName: "Banesco", amount: 2000, date: "2027-06-01", name: "Trip" };
        await save(plan([goal(trip)]));
        const change = { how: "edit", matching: "trip" } as const;
        await save(plan([goal({ ...change, amount: 1900 }), goal({ ...change, name: "Japan" })]));
        expect(goalsIn(db)).toMatchObject([{ name: "Japan", targetAmount: 1900 }]);
        // The goal is in another account.
        expect(problems(plan([goal({ accountName: "Zinli", how: "delete" })]))).toStrictEqual(["notFound"]);
        // Part of another account's name is not that account.
        expect(problems(plan([goal({ accountName: "Banes", how: "delete" })]))).toStrictEqual(["notFound"]);
        const rows = plan([goal({ accountName: "Banesco", how: "delete" })]);
        await run(accountsRepo.create(db, { currency: "USD", name: "Banésco" }));
        // Either account can be the one they said, though only one has a goal.
        const unsure = plan([goal({ accountName: "Banésco", how: "delete" })]);
        expect(unsure).toHaveLength(1);
        expect(chosenWrites({ choices: NONE, rows: unsure })).toStrictEqual([]);
        await run(accountsRepo.update(db, bank, { name: "Mercantil" }));
        const late = await Effect.runPromiseExit(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false));
        expect(Exit.isFailure(late)).toBeTruthy();
    });

    it("stops a free plan at its limits, counting what the same plan adds", async () => {
        const { plan } = await setUp();
        const people = ["Ana", "Pedro"].map((person) => debt({ person }));
        // Three accounts of the four a free plan holds, so one person fits.
        expect(problems(plan([...people, debt({ amount: 20 })], true))).toStrictEqual([null, "needsPro", null]);
        expect(problems(plan(people))).toStrictEqual([null, null]);
    });
});

describe("debts and payments Ori records", () => {
    it("moves the money once and keeps one person for two debts said together", async () => {
        const { bank, db, plan, save } = await setUp();
        const rows = plan([debt({ accountName: "Banesco" }), debt({ accountName: "Banesco", amount: 20 })]);
        await save(rows);
        const [ana, ...others] = personNamed(db, "Ana");
        expect(others).toStrictEqual([]);
        await expect(balanceOf(db, bank)).resolves.toBe(930);
        await expect(balanceOf(db, ana?.id ?? "")).resolves.toBe(70);

        await save(plan([debt({ accountName: "Banesco", amount: 30, person: "ana", verb: "gotPaidBack" })]));
        await expect(balanceOf(db, ana?.id ?? "")).resolves.toBe(40);
        expect(problems(plan([debt({ person: "Luis", verb: "paidBack" })]))).toStrictEqual(["unknownPerson"]);
        expect(problems(plan([debt({ accountName: "Wise" })]))).toStrictEqual(["otherCurrency"]);
    });

    it("takes back a debt with the person it added", async () => {
        const { bank, db, plan, save } = await setUp();
        const done = await save(plan([debt({ accountName: "Banesco" }), debt({ person: "Pedro", verb: "borrowed" })]));
        await expect(balanceOf(db, bank)).resolves.toBe(950);
        await run(undoOriPlan(db, done));
        await expect(balanceOf(db, bank)).resolves.toBe(1000);
        expect([...personNamed(db, "Ana"), ...personNamed(db, "Pedro")]).toStrictEqual([]);
    });

    it("files what was bought on credit as spending, with no money moved", async () => {
        const { bank, db, food, plan, save } = await setUp();
        await save(plan([debt({ amount: 30, categoryName: "Food", person: "Pedro", verb: "borrowed" })]));
        const [pedro] = personNamed(db, "Pedro");
        await expect(balanceOf(db, pedro?.id ?? "")).resolves.toBe(-30);
        await expect(balanceOf(db, bank)).resolves.toBe(1000);
        expect(db.all(sql`SELECT amount, categoryId, income FROM transactions WHERE deletedAt IS NULL`)).toStrictEqual([
            { amount: 30, categoryId: food, income: 0 },
        ]);
    });

    it("pays what a loan has due from its usual account, never more than is left", async () => {
        const { bank, db, plan, save } = await setUp();
        const loan = await carLoan(db, bank, 200);
        // 200 owed plus a month at 1%.
        const rows = plan([payment({ matching: "car" })]);
        expect(rows.map(({ write }) => (write?.do === "pay" ? write.amount : null))).toStrictEqual([202]);
        expect(problems(plan([payment({ amount: 203, matching: "car" })]))).toStrictEqual(["tooMuch"]);
        const done = await save(rows);
        await expect(balanceOf(db, loan)).resolves.toBe(0);
        await expect(balanceOf(db, bank)).resolves.toBe(798);
        expect(problems(plan([payment({ matching: "car" })]))).toStrictEqual(["notFound"]);
        await run(undoOriPlan(db, done));
        await expect(balanceOf(db, loan)).resolves.toBe(-200);
        await expect(balanceOf(db, bank)).resolves.toBe(1000);
    });

    it("asks which order when several fit, and pays the next installment of the one picked", async () => {
        const { bank, db, plan, save } = await setUp();
        const cashea = await run(accountsRepo.create(db, { currency: "USD", kind: "liability", name: "Cashea" }));
        const bought = new Date(Date.UTC(2026, 11, 1, 12));
        for (const [note, total] of [
            ["Shoes", 60],
            ["Phone", 90],
        ] as const) {
            await run(
                installmentsRepo.createOrder(db, {
                    purchase: {
                        accountId: cashea,
                        amount: total,
                        categoryId: null,
                        currency: "USD",
                        date: bought,
                        details: null,
                        income: false,
                        note,
                    },
                    schedule: generateSchedule({
                        amount: { total },
                        count: 3,
                        currency: "USD",
                        interval: { every: 14, kind: "days" },
                        purchaseDay: bought,
                        upfront: 0,
                    }),
                    upfront: null,
                })
            );
        }
        const rows = plan([payment({ accountName: "Banesco", matching: "cashea" })]);
        expect(chosenWrites({ choices: NONE, rows })).toStrictEqual([]);
        const phone = rows.find(({ name }) => name === "Phone");
        const choices = toggled(rows, NONE, phone?.key ?? "");
        const done = await save(rows, choices);
        await expect(balanceOf(db, bank)).resolves.toBe(970);
        const next = plan([payment({ accountName: "Banesco", matching: "phone" })]);
        expect(next.map(({ write }) => (write?.do === "pay" ? write.owed.nth : null))).toStrictEqual([2]);

        // The one read before is paid by now, so saving it again would pay twice.
        const again = await Effect.runPromiseExit(saveOriPlan(db, chosenWrites({ choices, rows }), false));
        expect(Exit.isFailure(again)).toBeTruthy();
        await run(undoOriPlan(db, done));
        await expect(balanceOf(db, bank)).resolves.toBe(1000);
    });

    it("never pays the same thing twice in one plan, or pays back more than is owed", async () => {
        const { bank, db, plan, save } = await setUp();
        await carLoan(db, bank, 200);
        await save(plan([debt({ accountName: "Banesco" })]));
        const back = (amount: number) => debt({ accountName: "Banesco", amount, verb: "gotPaidBack" });
        expect(problems(plan([back(100)]))).toStrictEqual(["tooMuch"]);
        expect(problems(plan([debt({ amount: 10, verb: "paidBack" })]))).toStrictEqual(["tooMuch"]);
        expect(problems(plan([back(40), back(30)]))).toStrictEqual([null, "byHand"]);
        const half = payment({ amount: 100, matching: "car" });
        expect(problems(plan([half, half]))).toStrictEqual([null, "byHand"]);
        // A month at 1% on 200 is 2, so this would pay nothing off.
        expect(problems(plan([payment({ amount: 1, matching: "car" })]))).toStrictEqual(["byHand"]);

        await run(accountsRepo.create(db, { currency: "USD", initialBalance: 50, kind: "person", name: "Ana" }));
        const rows = plan([back(40), back(30)]);
        const [first, , third] = rows;
        const choices = toggled(rows, toggled(rows, NONE, first?.key ?? ""), third?.key ?? "");
        expect(chosenWrites({ choices, rows })).toMatchObject([{ amount: 30 }]);
    });

    it("does not pay back a debt twice when another sentence names the one already picked", async () => {
        const { db, plan } = await setUp();
        for (const name of ["Ana Maria", "Ana-Maria"]) {
            await run(accountsRepo.create(db, { currency: "USD", initialBalance: 50, kind: "person", name }));
        }
        const back = (person: string) => debt({ accountName: "Banesco", amount: 30, person, verb: "gotPaidBack" });
        const unsure = plan([back("AnaMaria")]);
        const picked = toggled(unsure, NONE, unsure.find(({ name }) => name === "Ana Maria")?.key ?? "");
        const rows = plan([back("AnaMaria"), back("Ana Maria")]);
        expect(chosenWrites({ choices: picked, rows })).toHaveLength(2);
        const twice = await Effect.runPromiseExit(saveOriPlan(db, chosenWrites({ choices: picked, rows }), false));
        expect(Exit.isFailure(twice)).toBeTruthy();
        expect(chosenWrites({ choices: standingChoices(rows, picked), rows })).toHaveLength(1);
    });

    it("does not take back a loan and collect on it in the same plan", async () => {
        const { plan, save } = await setUp();
        await save(plan([debt({ accountName: "Banesco", details: "Rent" })]));
        const find = { accountName: null, amount: null, categoryName: null, currency: null, period: null } as const;
        const rows = plan([
            { do: "delete", find: { ...find, kind: "transfer", matching: "Rent", pick: "one" } },
            debt({ accountName: "Banesco", verb: "gotPaidBack" }),
        ]);
        expect(problems(rows)).toStrictEqual([null, "byHand"]);
    });

    it("adds one person for one name, in one currency, and keeps the day and the note of what they owe", async () => {
        const { db, plan, save } = await setUp();
        const rows = plan([
            debt({ date: "2026-12-20", details: "Dinner" }),
            debt({ amount: 5, person: "Ána" }),
            debt({ currency: "EUR" }),
        ]);
        expect(problems(rows)).toStrictEqual([null, null, "otherCurrency"]);
        await save(rows);
        expect(db.all(sql`SELECT currency FROM accounts WHERE kind = 'person'`)).toStrictEqual([{ currency: "USD" }]);
        const moves = db.all<{ amount: number; date: number; note: string }>(
            sql`SELECT amount, date, note FROM outsideMoves ORDER BY amount DESC`
        );
        expect(
            moves.map(({ amount, date, note }) => [amount, new Date(date).toISOString().slice(0, 10), note])
        ).toStrictEqual([
            [50, "2026-12-20", "Dinner"],
            [5, TODAY, ""],
        ]);
        // No category by that name on either side, so it may have been a sale.
        expect(problems(plan([debt({ categoryName: "Bikes" }), debt({ categoryName: "Food" })]))).toStrictEqual([
            "unknownCategory",
            null,
        ]);
    });

    it("saves nothing once what it was read from means something else, or a free plan has filled up", async () => {
        const { bank, db, plan } = await setUp();
        const saved = async (rows: readonly PlanRow[], locked: boolean) =>
            Exit.isSuccess(await Effect.runPromiseExit(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), locked)));
        const person = plan([debt({ accountName: "Banesco" })], true);
        await run(accountsRepo.create(db, { currency: "USD", name: "Fourth" }));
        await expect(saved(person, true)).resolves.toBe(false);
        await run(accountsRepo.update(db, bank, { name: "Mercantil" }));
        await expect(saved(person, false)).resolves.toBe(false);
        await expect(saved(plan([debt({ accountName: "Mercantil" })]), false)).resolves.toBe(true);
    });

    it("asks for the day when pay could fall on two of them", async () => {
        const { plan } = await setUp();
        const pattern = { kind: "fortnightly", weekday: 5 } as const;
        const read = [
            payday({ pattern }),
            payday({ date: "2027-01-07", pattern }),
            payday({ date: "2027-01-08", pattern }),
            payday({ date: "2026-12-31" }),
        ].map((step) => problems(plan([step]))[0]);
        expect(read).toStrictEqual(["needsDate", "needsDate", null, null]);
    });

    it("starts a payday on the next of its days, and saves nothing when another change fails", async () => {
        const { bank, db, plan, save } = await setUp();
        const rows = plan([payday({}), budget({ categoryName: "Food" })]);
        const days = () =>
            db
                .all<{ amount: number; date: number }>(
                    sql`SELECT amount, date FROM transactions WHERE deletedAt IS NULL ORDER BY date`
                )
                .map(({ amount, date }) => `${new Date(date).toISOString().slice(0, 10)} ${amount}`);
        await run(accountsRepo.archive(db, bank));
        const failed = await Effect.runPromiseExit(saveOriPlan(db, chosenWrites({ choices: NONE, rows }), false));
        expect(Exit.isFailure(failed)).toBeTruthy();
        expect([days(), budgetsIn(db)]).toStrictEqual([[], []]);
        await run(accountsRepo.restore(db, bank));
        await save(rows);
        expect(days()).toStrictEqual(["2026-12-31 1500", "2027-01-15 1500"]);
    });
});
