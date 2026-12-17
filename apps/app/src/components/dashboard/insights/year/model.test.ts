import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../../lib/dashboard-series-ledger";
import { categoryRow, transactionRow } from "../../../../lib/test-ledger";
import { headlineOf, monthEvidenceOf, plotOf, yearOf, yearOfSpan } from "./model";

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-11-20T15:00:00Z");
const scope = { accounts: [] } as const;

let sequence = 0;
const envelope = (localId: string) => {
    sequence += 1;
    return { deletedAt: null, deviceId: "device", localId, seq: sequence, updatedAt: 0, userId: "owner" };
};

const category = (localId: string, name: string) =>
    categoryRow({
        ...envelope(localId),
        name,
    });

const entry = (localId: string, iso: string, amount: number, categoryId: string, income = false) =>
    transactionRow({
        ...envelope(localId),
        accountId: "checking",
        amount,
        amountUsd: amount,
        categoryId,
        date: at(iso),
        day: at(iso),
        income,
        recurringType: RECURRING_TYPE.none,
    });

const books = (transactions: LedgerBooks["transactions"]): LedgerBooks => ({
    accounts: [],
    appMeta: [{ key: "timeZone", value: "UTC" }],
    budgetPlans: [],
    budgets: [],
    categories: [category("rent", "Salary"), category("food", "Groceries")],
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    savingsGoals: [],
    transactionSplits: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    transactions,
    transfers: [],
});

const partialRows = [
    entry("sep-pay", "2026-09-01T12:00:00Z", 900, "rent", true),
    entry("sep-food", "2026-09-08T12:00:00Z", 300, "food"),
    entry("oct-food", "2026-10-05T12:00:00Z", 100, "food"),
    entry("oct-refund", "2026-10-06T12:00:00Z", -100, "food"),
    entry("nov-pay", "2026-11-01T12:00:00Z", 900, "rent", true),
];

describe("the Year model", () => {
    it("keeps a month with entries and zero spend separate from a month with no data", () => {
        const model = yearOf(prepareLedger(books(partialRows), NOW), scope, "2026");
        const byKey = new Map(model.months.map((month) => [month.key, month]));

        expect(byKey.get("2026-01")?.active).toBe(false);
        expect(byKey.get("2026-12")?.active).toBe(false);
        expect(byKey.get("2026-09")).toMatchObject({ active: true, entries: 2, income: 900, net: 600, spent: 300 });
        expect(byKey.get("2026-10")).toMatchObject({ active: true, entries: 2, income: 0, net: 0, spent: 0 });
        expect(byKey.get("2026-11")).toMatchObject({ active: true, entries: 1, income: 900, net: 900, spent: 0 });
        expect(model.activeCount).toBe(3);
        expect(model.entries).toBe(5);
        expect(model.averages).toEqual({ income: 600, kept: 500, spent: 100 });
        expect(model.table.kind).toBe("month");
        expect(model.table.columns.map((column) => column.key)).toEqual(["2026-09", "2026-10", "2026-11"]);
        expect(model.table.totals).toEqual({ average: 100, income: 1800, kept: 1500, months: 3, spent: 300 });
    });

    it("summarises a partial current year instead of naming a best month", () => {
        const ledger = prepareLedger(books(partialRows), NOW);
        const model = yearOf(ledger, scope, "2026");
        const fact = headlineOf(model, "kept", null);

        expect(fact).toMatchObject({
            average: 500,
            firstEntry: "2026-09",
            income: 1800,
            kept: 1500,
            kind: "partial",
            lastMonth: "2026-11",
            measure: "kept",
            months: 3,
            total: 1500,
        });
        if (fact.kind !== "partial") {
            throw new Error("expected a partial-year fact");
        }
        expect(fact.rate).toBeCloseTo(1500 / 1800);
        expect(headlineOf(model, "spent", "2026-11")).toMatchObject({ kind: "partial", total: 300, average: 100 });
    });

    it("breaks the line at a month with no data and leaves a zero month as a point", () => {
        const ledger = prepareLedger(books(partialRows), NOW);
        const model = yearOf(ledger, scope, "2026");
        const plot = plotOf(model, "spent");

        expect(plot.points[8]?.value).toBe(300);
        expect(plot.points[9]?.value).toBe(0);
        expect(plot.points[9]).not.toBeNull();
        expect(plot.points[0]).toBeNull();
        expect(plot.segments).toHaveLength(1);

        const gapLedger = prepareLedger(
            books([
                entry("sep-food", "2026-09-08T12:00:00Z", 100, "food"),
                entry("nov-food", "2026-11-08T12:00:00Z", 200, "food"),
            ]),
            NOW
        );
        const gapModel = yearOf(gapLedger, scope, "2026");
        const gapPlot = plotOf(gapModel, "spent");
        expect(gapPlot.points[9]).toBeNull();
        expect(gapPlot.segments).toHaveLength(2);
        expect(gapPlot.segments.map((segment) => segment.length)).toEqual([1, 1]);
        expect(gapModel.table.kind).toBe("month");
        expect(gapModel.table.columns.map((column) => column.key)).toEqual(["2026-09", "2026-11"]);
    });

    it("sums quarters, carries the partial last quarter and picks the best month for each measure", () => {
        const months = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"] as const;
        const rows = months.flatMap((month, index) => [
            entry(`pay-${month}`, `2026-${month}-01T12:00:00Z`, 1000, "rent", true),
            entry(`food-${month}`, `2026-${month}-08T12:00:00Z`, (index + 1) * 100, "food"),
        ]);
        const ledger = prepareLedger(books(rows), NOW);
        const model = yearOf(ledger, scope, "2026");

        expect(model.activeCount).toBe(11);
        expect(model.table.kind).toBe("quarter");
        expect(model.table.columns.map((column) => column.key)).toEqual(["2026-Q1", "2026-Q2", "2026-Q3", "2026-Q4"]);
        expect(model.table.columns.map((column) => [column.from, column.to, column.months])).toEqual([
            ["2026-01", "2026-03", 3],
            ["2026-04", "2026-06", 3],
            ["2026-07", "2026-09", 3],
            ["2026-10", "2026-11", 2],
        ]);
        expect(model.table.columns.map((column) => column.spent)).toEqual([600, 1500, 2400, 2100]);
        expect(model.table.columns.map((column) => column.average)).toEqual([200, 500, 800, 1050]);
        expect(model.table.columns.reduce((sum, column) => sum + column.spent, 0)).toBe(model.table.totals.spent);
        expect(model.table.columns.reduce((sum, column) => sum + column.kept, 0)).toBe(model.table.totals.kept);
        expect(model.table.totals).toEqual({ average: 600, income: 11_000, kept: 4400, months: 11, spent: 6600 });

        expect(headlineOf(model, "kept", null)).toMatchObject({
            kind: "best",
            lastMonth: "2026-11",
            kept: 900,
            measure: "kept",
            month: "2026-01",
            selected: null,
            spent: 100,
            total: 4400,
            value: 900,
        });
        expect(headlineOf(model, "kept", "2026-11")).toMatchObject({
            kind: "best",
            selected: { key: "2026-11", value: -100 },
        });
        expect(headlineOf(model, "kept", "2026-01")).toMatchObject({ selected: null });
        expect(headlineOf(model, "income", null)).toMatchObject({
            kind: "best",
            measure: "income",
            month: "2026-11",
            total: 11_000,
            value: 1000,
        });
    });

    it("reads spending only for the lowest-spending month and month evidence when income is off", () => {
        const months = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"] as const;
        const rows = months.flatMap((month, index) => [
            entry(`pay-${month}`, `2026-${month}-01T12:00:00Z`, 1000, "rent", true),
            entry(`food-${month}`, `2026-${month}-08T12:00:00Z`, (index + 1) * 100, "food"),
        ]);
        const ledger = prepareLedger(books(rows), NOW);
        const model = yearOf(ledger, scope, "2026");
        const fact = headlineOf(model, "spent", null);

        expect(fact).toMatchObject({
            average: 600,
            kind: "best",
            measure: "spent",
            month: "2026-01",
            total: 6600,
            value: 100,
        });
        const evidence = monthEvidenceOf(ledger, scope, "2026-11", "spent");
        expect(evidence).toMatchObject({ income: 1000, kept: -100, spent: 1100 });
        expect(evidence.entries.map((row) => row.id)).toEqual(["food-11"]);
        expect(evidence.categories.map((row) => row.id)).toEqual(["food"]);
        expect(monthEvidenceOf(ledger, scope, "2026-11", "kept").entries).toHaveLength(2);
    });

    it("falls back to empty when the year has no entries", () => {
        const ledger = prepareLedger(books([entry("old", "2025-12-08T12:00:00Z", 100, "food")]), NOW);
        const model = yearOf(ledger, scope, "2026");

        expect(model.activeCount).toBe(0);
        expect(model.entries).toBe(0);
        expect(model.months.every((month) => !month.active)).toBe(true);
        expect(model.table.columns).toEqual([]);
        expect(headlineOf(model, "kept", null)).toEqual({ kind: "empty", year: "2026" });
        expect(yearOfSpan("2026-11", "2026-11-20")).toBe("2026");
        expect(yearOfSpan("nonsense", "2026-11-20")).toBe("2026");
    });
});
