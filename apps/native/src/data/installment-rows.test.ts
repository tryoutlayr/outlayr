// @vitest-environment jsdom
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { countedContributions, schedulesByPurchase } from "@outlayr/money/installments-by-month";
import { buildRateTable, sumValuedIn } from "@outlayr/money/valuation";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";

import { budgets, categories, installmentPlans, installments, transactionSplits, transactions } from "@/db/schema";
import { migratedDatabase, storeMetaText } from "@/db/test-database";
import { buyLaptop } from "@/db/test-installments";
import { groupByDay } from "@/domain/day-sections";

import { useCategoryBudget } from "./budgets";
import { useWindowTransactions } from "./insights-transactions";
import { cutInstallmentRows } from "./installment-rows";

const valuation = { displayCurrency: "USD", rates: buildRateTable([]) };

vi.mock("expo-localization", () => ({ getCalendars: () => [{ timeZone: "UTC" }], getLocales: () => [] }));
vi.mock("./use-valuation", () => ({ useValuation: () => valuation, useValuationIn: () => valuation }));

const NOW = new Date(2026, 9, 25, 15);
const OCT = new Date(2026, 9, 1);

async function seed(): Promise<ReturnType<typeof migratedDatabase>> {
    const db = migratedDatabase();
    await db.insert(categories).values([
        { id: "all", income: false, name: "All", updatedAt: NOW },
        { id: "food", income: false, name: "Food", parentId: "all", updatedAt: NOW },
        { id: "home", income: false, name: "Home", parentId: "all", updatedAt: NOW },
        { id: "tech", income: false, name: "Tech", parentId: "all", updatedAt: NOW },
    ]);
    await db.insert(budgets).values([
        {
            amount: 1000,
            categoryId: "all",
            currency: "USD",
            dateCreated: OCT,
            id: "allBudget",
            startDate: OCT,
            type: BUDGET_TYPE.month,
            updatedAt: NOW,
        },
        {
            amount: 500,
            categoryId: "food",
            currency: "USD",
            dateCreated: OCT,
            id: "foodBudget",
            startDate: OCT,
            type: BUDGET_TYPE.month,
            updatedAt: NOW,
        },
    ]);
    await buyLaptop(db, new Date(2026, 6, 20, 9), [new Date(2026, 9, 5), new Date(2026, 9, 20)]);
    const boughtOn = new Date(2026, 9, 10, 9);
    const stamps = { dateCreated: boughtOn, updatedAt: boughtOn };
    await db.insert(transactions).values({
        amount: 90,
        amountUsd: 90,
        categoryId: "food",
        currency: "USD",
        date: boughtOn,
        day: boughtOn,
        id: "split",
        income: false,
        month: boughtOn,
        note: "Dinner set",
        updatedAt: boughtOn,
    });
    await db.insert(transactionSplits).values([
        { amount: 60, categoryId: "food", id: "split-food", sortOrder: 0, transactionId: "split", updatedAt: boughtOn },
        { amount: 30, categoryId: "home", id: "split-home", sortOrder: 1, transactionId: "split", updatedAt: boughtOn },
    ]);
    await db.insert(installmentPlans).values({
        ...stamps,
        accountId: "store",
        id: "splitPlan",
        transactionId: "split",
    });
    await db.insert(installments).values(
        [new Date(2026, 9, 12), new Date(2026, 9, 15), new Date(2026, 10, 1)].map((dueDate, index) => ({
            amount: 30,
            dueDate,
            id: `split-due-${index}`,
            planId: "splitPlan",
            sequence: index + 1,
            updatedAt: boughtOn,
        }))
    );
    storeMetaText(db, "installmentsByMonth", "true");
    return db;
}

describe("installment list rows", () => {
    it("budget detail rows add up to the total with older and split purchases and two installments in one window", async () => {
        const db = await seed();
        const { result, unmount } = await renderHook(() => ({
            all: useCategoryBudget(db, "allBudget", NOW.getTime()),
            food: useCategoryBudget(db, "foodBudget", NOW.getTime()),
        }));

        const { all } = result.current;
        expect(all.budget?.spent).toBe(390);
        expect(all.transactions).toHaveLength(4);
        expect(sumValuedIn(all.transactions, "USD", valuation.rates)).toBe(390);
        expect(new Set(all.transactions.map((row) => row.key)).size).toBe(4);
        expect(all.transactions.filter((row) => row.installment?.planId === "plan")).toHaveLength(2);
        expect(all.transactions.filter((row) => row.installment?.planId === "splitPlan")).toHaveLength(2);
        const sections = groupByDay(all.transactions, "USD", valuation.rates);
        expect(sections.reduce((total, section) => total + section.total, 0)).toBe(-390);

        const { food } = result.current;
        expect(food.budget?.spent).toBe(40);
        expect(food.transactions).toHaveLength(2);
        expect(sumValuedIn(food.transactions, "USD", valuation.rates)).toBe(40);
        expect(food.transactions.every((row) => row.amount === 20 && row.installment?.of === 3)).toBe(true);
        await unmount();
    });

    it("insights drill-in rows add up to their total for an older purchase and a split purchase", async () => {
        const db = await seed();
        const { result, unmount } = await renderHook(() => ({
            all: useWindowTransactions(db, {
                end: new Date(2026, 10, 1),
                income: false,
                nowMs: NOW.getTime(),
                start: OCT,
            }),
            food: useWindowTransactions(db, {
                categoryId: "food",
                end: new Date(2026, 10, 1),
                income: false,
                nowMs: NOW.getTime(),
                start: OCT,
            }),
        }));

        expect(result.current.all).toHaveLength(4);
        expect(sumValuedIn(result.current.all, "USD", valuation.rates)).toBe(390);
        expect(new Set(result.current.all.map((row) => row.key)).size).toBe(4);

        expect(result.current.food).toHaveLength(2);
        expect(sumValuedIn(result.current.food, "USD", valuation.rates)).toBe(40);
        expect(result.current.food.every((row) => row.installment?.of === 3)).toBe(true);
        await unmount();
    });

    it("a list in a third currency keeps the purchase day's rate, as its total does", () => {
        const boughtOn = new Date(2026, 6, 20, 9);
        const due = [new Date(2026, 9, 5), new Date(2026, 9, 20)];
        const rates = buildRateTable([
            { date: "2026-07-01", quote: "EUR", rate: 0.9 },
            { date: "2026-10-01", quote: "EUR", rate: 0.5 },
        ]);
        const purchase = {
            amount: 40_000,
            amountUsd: 100,
            categoryId: "tech",
            currency: "VES",
            date: boughtOn,
            day: boughtOn,
            id: "laptop",
            income: false,
        };
        const schedules = schedulesByPurchase(
            [{ currency: "USD", id: "plan", transactionId: "laptop" }],
            due.map((dueDate, index) => ({ amount: 50, dueDate, planId: "plan", sequence: index + 1 })),
            [purchase]
        );
        const october = { endInclusive: true, endMs: NOW.getTime(), startMs: OCT.getTime() };
        const rows = cutInstallmentRows(
            [{ ...purchase, lent: 0 }],
            { categoryIds: null, parts: new Map(), schedules },
            october,
            "EUR",
            rates
        );
        const total = countedContributions(
            [purchase],
            { now: NOW, since: OCT },
            { parts: new Map(), schedules },
            () => null,
            "EUR",
            rates
        ).reduce((sum, { amount }) => sum + amount, 0);

        expect(total).toBe(90);
        expect(groupByDay(rows, "EUR", rates).reduce((sum, section) => sum + section.total, 0)).toBe(-total);
        expect(rows.map(({ amount, currency }) => [amount, currency])).toStrictEqual([
            [20_000, "VES"],
            [20_000, "VES"],
        ]);
    });

    it("a category's rows count what the category counts beside the others, and never offer more than was paid", () => {
        const boughtOn = new Date(2026, 6, 20, 9);
        const purchase = {
            amount: 120.02,
            amountUsd: 120.02,
            categoryId: "food",
            currency: "USD",
            date: boughtOn,
            id: "dinner",
            income: false,
            lent: 0,
        };
        const parts = new Map([["dinner", ["food", "home"].map((categoryId) => ({ amount: 60.01, categoryId }))]]);
        const schedules = schedulesByPurchase(
            [{ currency: "USD", id: "plan", transactionId: "dinner" }],
            [new Date(2026, 9, 5), new Date(2026, 10, 5)].map((dueDate, index) => ({
                amount: 60.01,
                dueDate,
                planId: "plan",
                sequence: index + 1,
            })),
            [purchase]
        );
        const october = { endInclusive: true, endMs: NOW.getTime(), startMs: OCT.getTime() };
        const amountOf = (id: string) => {
            const [row] = cutInstallmentRows(
                [purchase],
                { categoryIds: [id], parts, schedules },
                october,
                "USD",
                valuation.rates
            );
            return row === undefined ? null : [row.amount, row.amount + row.lent];
        };
        const spent = countedContributions(
            [purchase],
            { now: NOW, since: OCT },
            { parts, schedules },
            () => null,
            "USD",
            valuation.rates
        );
        for (const id of ["food", "home"]) {
            const counted = spent.find((row) => row.categoryId === id)?.amount;
            expect(amountOf(id)).toStrictEqual([counted, 60.01]);
        }
    });
});
