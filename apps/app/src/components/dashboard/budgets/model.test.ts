import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { budgetRow, categoryRow, docOf, ledgerBooks, transactionRow, transactionSplitRow } from "@/lib/test-ledger";

import {
    allBudgetsDetail,
    allBudgetsHistory,
    budgetDetail,
    budgetsOverview,
    headline,
    limitPreview,
    limitTargets,
    linePace,
    overallDetail,
    planLeftOf,
    statusFor,
} from "./model";

const NOW = Date.parse("2026-11-10T15:00:00Z");

const category = (localId: string, parentId: string | null = null) =>
    categoryRow({
        color: "#336699",
        localId,
        name: localId,
        parentId,
    });

const entry = (localId: string, categoryId: string | null, day: string, amount: number, income = false) =>
    transactionRow({
        accountId: "a",
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(`${day}T12:00:00Z`),
        day: Date.parse(`${day}T00:00:00Z`),
        income,
        localId,
    });

const part = (transactionId: string, categoryId: string, amount: number, sortOrder: number) =>
    transactionSplitRow({
        amount,
        categoryId,
        localId: `part-${sortOrder}`,
        sortOrder,
        transactionId,
    });

const foodLimit = budgetRow({
    amount: 300,
    amountUsd: 300,
    categoryId: "food",
    localId: "food-limit",
    startDate: Date.parse("2026-11-01T00:00:00Z"),
    type: BUDGET_TYPE.month,
});

const ledgerWith = (budgets: Doc<"budgets">[], mainBudget: Doc<"mainBudget">[] = []) =>
    prepareLedger(
        ledgerBooks({
            appMeta: [{ key: "timeZone", value: "UTC" }],
            budgets,
            mainBudget,
            categories: [category("food"), category("groceries", "food"), category("fun"), category("salary")],
            transactions: [
                entry("jun", "food", "2026-06-08", 900),
                entry("sep", "food", "2026-09-12", 200),
                entry("oct", "food", "2026-10-08", 100),
                entry("groceries", "groceries", "2026-11-03", 200),
                entry("dinner", "food", "2026-11-05", 150),
                entry("cinema", "fun", "2026-11-06", 50),
                entry("pay", "salary", "2026-11-01", 3000, true),
            ],
        }),
        NOW
    );

const overallLimit = (fields: Partial<Doc<"mainBudget">> = {}) =>
    docOf<"mainBudget">({
        amount: 500,
        amountUsd: 500,
        currency: "USD",
        dateCreated: 0,
        deletedAt: null,
        deviceId: "device",
        green: false,
        localId: "overall-limit",
        name: null,
        rollover: false,
        seq: 1,
        startDate: Date.parse("2026-11-01T00:00:00Z"),
        type: BUDGET_TYPE.month,
        updatedAt: 0,
        userId: "owner",
        ...fields,
    });

const ledger = ledgerWith([foodLimit]);

describe("budgetsOverview", () => {
    const overview = budgetsOverview(ledger, periodOf("2026-11", 1));

    it("counts a subcategory's spending against its parent's limit", () => {
        expect(overview.lines.map((line) => [line.categoryId, line.standing.spent, line.status])).toStrictEqual([
            ["food", 350, "over"],
        ]);
        expect(overview.totals).toMatchObject({ onTrack: 0, over: 1, spent: 350 });
    });

    it("counts a child's limit inside its parent's once in the totals", () => {
        const groceriesLimit = { ...foodLimit, amount: 100, categoryId: "groceries", localId: "groceries-limit" };
        const nested = budgetsOverview(ledgerWith([foodLimit, groceriesLimit]), periodOf("2026-11", 1));
        expect(nested.lines).toHaveLength(2);
        expect(nested.totals).toMatchObject({ limits: 300, spent: 350 });
        expect(nested.pace).toMatchObject({ limit: 300, spent: 350 });
    });

    it("counts a child's days outside a shorter parent window against the child's share of its limit", () => {
        const weeklyFood = { ...foodLimit, startDate: Date.parse("2026-11-08T00:00:00Z"), type: BUDGET_TYPE.week };
        const groceriesLimit = { ...foodLimit, amount: 90, categoryId: "groceries", localId: "groceries-limit" };
        const mixed = budgetsOverview(ledgerWith([weeklyFood, groceriesLimit]), periodOf("2026-11", 1));
        expect(mixed.totals).toMatchObject({ limits: 369, spent: 200 });
        expect(mixed.pace).toMatchObject({ limit: 369, spent: 200 });
    });

    it("splits the month footer by category even when weekly and yearly limits span different days", () => {
        const yearlyFood = { ...foodLimit, startDate: Date.parse("2026-01-01T00:00:00Z"), type: BUDGET_TYPE.year };
        const weeklyFun = {
            ...foodLimit,
            categoryId: "fun",
            localId: "fun-limit",
            startDate: Date.parse("2026-11-08T00:00:00Z"),
            type: BUDGET_TYPE.week,
        };
        const { books } = ledgerWith([yearlyFood, weeklyFun]);
        const mixed = prepareLedger(
            {
                ...books,
                transactions: [
                    ...books.transactions,
                    entry("other", "salary", "2026-11-09", 30),
                    entry("unfiled", null, "2026-11-09", 20),
                ],
            },
            NOW
        );
        const { totals } = budgetsOverview(mixed, periodOf("2026-11", 1));
        expect(totals).toMatchObject({ budgeted: 400, open: 30, uncategorized: 20, total: 450 });
    });

    it("leaves a child's spending after the month being read out of its totals", () => {
        const yearlyGroceries = {
            ...foodLimit,
            categoryId: "groceries",
            localId: "groceries-limit",
            startDate: Date.parse("2026-01-01T00:00:00Z"),
            type: BUDGET_TYPE.year,
        };
        const september = budgetsOverview(ledgerWith([foodLimit, yearlyGroceries]), periodOf("2026-09", 1));
        expect(september.totals.spent).toBe(200);
        expect(september.pace?.spent).toBe(200);
    });

    it("leaves a limited subcategory's spending out of its unlimited parent's open line", () => {
        const groceriesLimit = { ...foodLimit, categoryId: "groceries", localId: "groceries-limit" };
        const { open } = budgetsOverview(ledgerWith([groceriesLimit]), periodOf("2026-11", 1));
        expect(open.map((line) => [line.categoryId, line.spent])).toStrictEqual([
            ["food", 150],
            ["fun", 50],
        ]);
    });

    it("leaves budgeted categories and income out of the open spending", () => {
        expect(overview.open.map((line) => [line.categoryId, line.spent, line.share])).toStrictEqual([
            ["fun", 50, 50 / 400],
        ]);
        expect(overview.totals.total).toBe(400);
    });
});

describe("budgets in a currency no rate converts", () => {
    const unpriced = budgetRow({ ...foodLimit, amount: 900, amountUsd: null, currency: "VES" });

    it("shows past windows without a deficit and names what each of them leaves out", () => {
        const { books } = ledgerWith([unpriced]);
        const detail = budgetDetail(
            prepareLedger(
                {
                    ...books,
                    transactions: [
                        ...books.transactions,
                        { ...entry("ves", "food", "2026-10-09", 5000), amountUsd: null, currency: "VES" },
                    ],
                },
                NOW
            ),
            "food",
            periodOf("2026-11", 1)
        );
        expect(detail?.history.map((window) => window.limit)).toStrictEqual([null, null, null, null, null, null]);
        expect(detail?.history.flatMap((window) => window.leftOut)).toStrictEqual(["ves"]);
        expect(allBudgetsHistory(ledgerWith([unpriced]), periodOf("2026-11", 1)).at(-1)?.limit).toBeNull();
    });

    it("leaves both the limit and its spending out of All budgets, and still counts a priced child", () => {
        const priced = (categoryId: string, amount: number) =>
            budgetRow({ ...foodLimit, amount, amountUsd: amount, categoryId, localId: `${categoryId}-limit` });
        const mixed = ledgerWith([unpriced, priced("groceries", 100), priced("fun", 80)]);
        const november = periodOf("2026-11", 1);
        const overview = budgetsOverview(mixed, november);
        expect(overview.totals).toMatchObject({ limits: 180, spent: 250 });
        expect(headline(overview)).toMatchObject({ known: true, left: -70, over: true });
        expect(allBudgetsHistory(mixed, november).at(-1)).toMatchObject({ limit: 180, spent: 250 });
        const detail = allBudgetsDetail(mixed, november);
        expect(detail.daily.at(-1)).toBe(250);
        expect(detail.rows.map((row) => row.id)).toStrictEqual(["cinema", "groceries"]);
    });
});

describe("a limit anchored on the running window, as a phone keeps it", () => {
    it("marks a running limit near from 90% used and not one hair below", () => {
        const nearLimit = { ...foodLimit, amount: 380 };
        const [near] = budgetsOverview(ledgerWith([nearLimit]), periodOf("2026-11", 1)).lines;
        expect(near?.status).toBe("near");
        const underLimit = { ...foodLimit, amount: 390 };
        const [under] = budgetsOverview(ledgerWith([underLimit]), periodOf("2026-11", 1)).lines;
        expect(under?.status).toBe("onTrack");
    });

    it("includes the exact 90 percent boundary in minor units", () => {
        expect(statusFor("current", 100.4, 90.36, "USD")).toBe("near");
        expect(statusFor("current", 100.4, 90.35, "USD")).toBe("onTrack");
    });

    it("paces the weekly overall limit and its detail from the same first day", () => {
        const start = Date.parse("2026-11-15T00:00:00Z");
        const weekly = prepareLedger(
            ledgerBooks({
                appMeta: [{ key: "timeZone", value: "UTC" }],
                mainBudget: [overallLimit({ type: BUDGET_TYPE.week, startDate: start })],
                categories: [category("food")],
                transactions: [entry("lunch", "food", "2026-11-15", 20)],
            }),
            start + 15 * 60 * 60 * 1000
        );
        const period = periodOf("2026-11", 1);
        const { pace } = budgetsOverview(weekly, period);
        expect(pace).toMatchObject({
            forecast: 140,
            daysLeft: 7,
            daily: [20],
            window: { from: "2026-11-15", to: "2026-11-21" },
        });
        expect(overallDetail(weekly, period)?.line?.forecast).toBe(pace?.forecast);
    });

    it("sums yearly and monthly forecasts without dropping earlier spending from the chart or the list", () => {
        const annual = { ...foodLimit, type: BUDGET_TYPE.year, startDate: Date.parse("2026-01-01T00:00:00Z") };
        const monthly = { ...foodLimit, categoryId: "fun", localId: "fun-limit" };
        const mixed = ledgerWith([annual, monthly]);
        const period = periodOf("2026-11", 1);
        const { pace } = budgetsOverview(mixed, period);
        expect(pace?.forecast).toBeCloseTo((1550 * 365) / 314 + 150, 2);
        expect(pace?.daily.at(-1)).toBe(1600);
        const detail = allBudgetsDetail(mixed, period);
        expect(detail.rows.reduce((sum, row) => sum + row.amount, 0)).toBe(detail.spent);
    });

    it("reads the running limit chain, forecast, out date and daily allowance", () => {
        const wide = { ...foodLimit, amount: 600 };
        const model = budgetsOverview(ledgerWith([wide]), periodOf("2026-11", 1));
        const [line] = model.lines;
        expect(line).toMatchObject({
            base: 600,
            carry: 0,
            effective: 600,
            forecast: 1050,
            leftPerDay: 11.9,
            outDate: "2026-11-18",
        });
        expect(model.pace).toMatchObject({ forecast: 1050, leftPerDay: 11.9, outDate: "2026-11-18" });
    });

    it("leaves forecast, out date and daily allowance off a closed month", () => {
        const october = budgetsOverview(ledger, periodOf("2026-10", 1));
        expect(october.lines[0]).toMatchObject({ forecast: null, leftPerDay: null, outDate: null });
        expect(october.pace).toMatchObject({ forecast: null, leftPerDay: null, outDate: null });
    });

    it("reads an earlier month's own window", () => {
        const [food] = budgetsOverview(ledger, periodOf("2026-09", 1)).lines;
        expect(food?.standing).toMatchObject({ from: "2026-09-01", spent: 200, to: "2026-09-30" });
    });
});

describe("overallDetail", () => {
    it("returns null while no overall limit exists", () => {
        expect(overallDetail(ledger, periodOf("2026-11", 1))).toBeNull();
    });

    it("stops an annual limit’s transactions at the viewed month even if the window remains open", () => {
        const withMain = ledgerWith(
            [],
            [
                overallLimit({
                    startDate: Date.parse("2026-01-01T00:00:00Z"),
                    type: BUDGET_TYPE.year,
                }),
            ]
        );
        const detail = overallDetail(withMain, periodOf("2026-09", 1));
        expect(detail?.rows.map((row) => row.amount)).toStrictEqual([200, 900]);
        expect(detail?.daily.at(-1)).toBe(detail?.spent);
        expect(detail?.line?.forecast).toBeNull();
    });

    it("reads all spending, recent rows and the overall history", () => {
        const withMain = ledgerWith([foodLimit], [overallLimit()]);
        const detail = overallDetail(withMain, periodOf("2026-11", 1));
        expect(detail).toMatchObject({
            categoryId: "overall",
            phase: "current",
            daysLeft: 21,
            spent: 400,
            window: { from: "2026-11-01", to: "2026-11-30" },
        });
        expect(detail?.line?.effective).toBe(500);
        expect(detail?.rows.map((row) => row.amount)).toStrictEqual([50, 150, 200]);
        expect(detail?.days).toHaveLength(10);
        expect(detail?.daily.at(-1)).toBe(400);
        expect(detail?.history).toHaveLength(6);
        expect(detail?.history.at(-1)).toMatchObject({ from: "2026-11-01", limit: 500, spent: 400 });
        expect(detail?.selected).toBe(5);
    });
});

describe("allBudgetsDetail", () => {
    it("reads every budgeted category together without counting open spending in the limit", () => {
        const detail = allBudgetsDetail(ledger, periodOf("2026-11", 1));
        expect(detail).toMatchObject({
            categoryId: "overall",
            line: null,
            phase: "current",
            spent: 350,
            window: { from: "2026-11-01", to: "2026-11-30" },
        });
        expect(detail.rows.map((row) => row.amount)).toStrictEqual([150, 200]);
        expect(detail.share).toBeCloseTo(350 / 400);
        expect(detail.history.at(-1)).toMatchObject({
            from: "2026-11-01",
            limit: 300,
            phase: "current",
            spent: 350,
        });
    });
});

describe("planLeftOf", () => {
    it("subtracts what a category spent this month from its monthly plan", () => {
        expect(planLeftOf(ledger, 900, 649.12)).toBe(250.88);
        expect(planLeftOf(ledger, 520, 221.79)).toBe(298.21);
        expect(planLeftOf(ledger, 0.3, 0.1)).toBe(0.2);
    });
});

describe("budgetDetail", () => {
    it("counts today and every day after it in the running window, all of one not yet open", () => {
        expect(budgetDetail(ledger, "food", periodOf("2026-11", 1))?.daysLeft).toBe(21);
        const ahead = budgetDetail(ledger, "food", periodOf("2026-12", 1));
        expect(ahead).toMatchObject({ daysLeft: 31, phase: "ahead", rows: [], selected: -1 });
    });

    it("reads a closed window from its own history when it is beyond the running one's bars", () => {
        const june = budgetDetail(ledger, "food", periodOf("2026-06", 1));
        expect(june?.history.at(-1)?.from).toBe("2026-06-01");
        expect(june?.selected).toBe((june?.history.length ?? 0) - 1);
        expect(june?.daysLeft).toBe(0);
    });

    it("takes the typical spend from closed windows before the one being read", () => {
        expect(budgetDetail(ledger, "food", periodOf("2026-10", 1))?.typical.amount).toBe(200);
    });
});

describe("limitPreview", () => {
    it("counts the closed windows a draft limit would have run over", () => {
        const preview = limitPreview(ledger, "food", { amount: 120, startDay: null, type: BUDGET_TYPE.month });
        expect(preview).toMatchObject({ closed: 4, current: { spent: 350 }, daysLeft: 21, over: 1 });
    });

    it("gives no verdict over windows that spent nothing", () => {
        const yearly = limitPreview(ledger, "food", { amount: 120, startDay: null, type: BUDGET_TYPE.year });
        expect(yearly).toMatchObject({ closed: 4, over: null });
    });
});

describe("limitTargets", () => {
    // A new account could set no limit: only a category that already held an expense could take one.
    it("offers an expense category before anything is spent on it", () => {
        const fresh = prepareLedger(
            ledgerBooks({
                appMeta: [{ key: "timeZone", value: "UTC" }],
                categories: [
                    category("rent"),
                    category("water", "rent"),
                    categoryRow({ income: true, localId: "salary" }),
                    categoryRow({ deletedAt: 1, localId: "gone" }),
                ],
            }),
            NOW
        );
        expect([...limitTargets(fresh).keys()]).toStrictEqual(["rent"]);
    });
});

describe("linePace", () => {
    it("projects a monthly window past its limit and names the day it runs out", () => {
        const pace = linePace({ effectiveLimit: 600, from: "2026-11-01", spent: 250, to: "2026-11-30" }, "2026-11-10");
        expect(pace).toStrictEqual({ even: 200, projected: 750, runOut: "2026-11-25" });
    });

    it("reads nothing outside the line's own window", () => {
        expect(
            linePace({ effectiveLimit: 600, from: "2026-11-01", spent: 700, to: "2026-11-30" }, "2026-12-02")
        ).toStrictEqual({ even: null, projected: null, runOut: null });
    });

    it("gives no run-out day to a window already past its limit", () => {
        const pace = linePace({ effectiveLimit: 600, from: "2026-11-01", spent: 700, to: "2026-11-30" }, "2026-11-10");
        expect(pace.runOut).toBeNull();
    });

    it("reads a window that projects a hair past its limit as still under it", () => {
        const pace = linePace(
            { effectiveLimit: 36.05, from: "2026-11-01", spent: 5.15, to: "2026-11-07" },
            "2026-11-01"
        );
        expect(pace.runOut).toBeNull();
        expect(pace.projected).toBeLessThanOrEqual(36.05);
    });
});

describe("a budget on a split entry", () => {
    const split = prepareLedger(
        ledgerBooks({
            appMeta: [{ key: "timeZone", value: "UTC" }],
            budgets: [foodLimit],
            categories: [category("food"), category("groceries", "food"), category("market", "food")],
            transactionSplits: [part("run", "groceries", 70, 0), part("run", "market", 30, 1)],
            transactions: [entry("run", "food", "2026-11-04", 100)],
        }),
        NOW
    );

    it("lists only the budgeted part of a split entry under All budgets", () => {
        const groceries = { ...foodLimit, categoryId: "groceries" };
        const onlyGroceries = prepareLedger({ ...split.books, budgets: [groceries] }, NOW);
        const detail = allBudgetsDetail(onlyGroceries, periodOf("2026-11", 1));
        expect(detail.rows.map((row) => [row.id, row.amount])).toStrictEqual([["run", 70]]);
        expect(detail.spent).toBe(70);
    });

    it("excludes a limited child's split from its open parent's detail, daily spending and history", () => {
        const groceries = { ...foodLimit, categoryId: "groceries" };
        const onlyGroceries = prepareLedger({ ...split.books, budgets: [groceries] }, NOW);
        const period = periodOf("2026-11", 1);
        const overview = budgetsOverview(onlyGroceries, period);
        const detail = budgetDetail(onlyGroceries, "food", period);
        expect(overview.open[0]).toMatchObject({ categoryId: "food", spent: 30 });
        expect(detail?.spent).toBe(30);
        expect(detail?.daily.at(-1)).toBe(30);
        expect(detail?.history.at(-1)?.spent).toBe(30);
        expect(detail?.rows.map((row) => [row.id, row.amount])).toStrictEqual([["run", 30]]);
    });

    it("counts each part against the category's limit and lists the entry once", () => {
        const period = periodOf("2026-11", 1);
        const overview = budgetsOverview(split, period);
        const detail = budgetDetail(split, "food", period);
        if (detail === null) {
            throw new Error("the food budget should have a detail");
        }

        expect(overview.lines.map((line) => [line.categoryId, line.standing.spent])).toStrictEqual([["food", 100]]);
        expect(detail.spent).toBe(100);
        expect(detail.rows).toHaveLength(1);
        expect(detail.rows[0]?.amount).toBe(100);
    });
});
