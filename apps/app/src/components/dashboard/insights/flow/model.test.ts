import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { categoryRow, ledgerBooks, transactionRow, transactionSplitRow, transferRow } from "@/lib/test-ledger";

import { depositGroupsOf, headlineOf, runningNetOf, salaryDepositsOf, waterfallOf } from "./model";
import { boundsOf } from "./waterfall-chart";

const NOW = Date.parse("2026-11-30T23:00:00Z");
const NOVEMBER = periodOf("2026-11", 1);
const ALL = { accounts: [] } as const;

const category = (localId: string, name: string) => categoryRow({ color: "#888888", localId, name });

const entry = (localId: string, iso: string, amount: number, categoryId: string, fields: { income?: boolean } = {}) =>
    transactionRow({
        accountId: "checking",
        localId,
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(iso),
        day: Date.parse(iso),
        income: fields.income ?? false,
        note: localId,
    });

const ledgerOf = (transactions: ReturnType<typeof transactionRow>[], transfers = [transferRow({ localId: "move" })]) =>
    prepareLedger(
        ledgerBooks({
            accounts: [],
            appMeta: [{ key: "timeZone", value: "UTC" }],
            categories: [category("salary", "Salary"), category("food", "Groceries"), category("travel", "Travel")],
            transactions,
            transfers,
        }),
        NOW
    );

describe("running net", () => {
    it("groups actual deposits by date", () => {
        const ledger = ledgerOf([
            entry("pay-a", "2026-11-05T09:00:00Z", 1000, "salary", { income: true }),
            entry("pay-b", "2026-11-05T16:00:00Z", 500, "salary", { income: true }),
            entry("pay-c", "2026-11-12T09:00:00Z", 800, "salary", { income: true }),
        ]);
        const groups = depositGroupsOf(ledger, ALL, NOVEMBER.from, NOVEMBER.to);

        expect(groups.map((group) => [group.day, group.amount, group.count])).toEqual([
            ["2026-11-05", 1500, 2],
            ["2026-11-12", 800, 1],
        ]);
        expect(groups[0]?.sources[0]?.name).toBe("Salary");
        expect(salaryDepositsOf(ledger, ALL, NOVEMBER.from, NOVEMBER.to)).toBe(true);
    });

    it("keeps expenses before the first deposit in the running balance and its own window", () => {
        const ledger = ledgerOf([
            entry("early", "2026-11-02T12:00:00Z", 30, "food"),
            entry("pay", "2026-11-05T09:00:00Z", 100, "salary", { income: true }),
            entry("late", "2026-11-10T12:00:00Z", 90, "food"),
            entry("pay-two", "2026-11-20T09:00:00Z", 100, "salary", { income: true }),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, ALL);

        expect(
            flow.payWindows.map((window) => [window.from, window.to, window.income, window.spent, window.net])
        ).toEqual([
            ["2026-11-01", "2026-11-04", 0, 30, -30],
            ["2026-11-05", "2026-11-19", 100, 90, 10],
            ["2026-11-20", "2026-11-30", 100, 0, 100],
        ]);
        expect(flow.days.find((day) => day.day === "2026-11-02")?.net).toBe(-30);
        expect(flow.days.find((day) => day.day === "2026-11-10")?.net).toBe(-20);
        expect(flow.sinceDeposit?.spent).toBe(0);
    });

    it("counts only spending after the last scoped deposit, including refunds and today's purchases", () => {
        const ledger = ledgerOf([
            entry("early", "2026-11-29T08:00:00Z", 100, "salary", { income: true }),
            entry("before", "2026-11-29T09:00:00Z", 37, "food"),
            entry("pay", "2026-11-29T10:00:00Z", 110, "salary", { income: true }),
            entry("after", "2026-11-29T11:00:00Z", 200, "food"),
            entry("refund", "2026-11-29T12:00:00Z", -15, "food"),
            { ...entry("today", "2026-11-30T11:00:00Z", 1, "travel"), amountUsd: 1.25, currency: "EUR" },
            { ...entry("other", "2026-11-30T12:00:00Z", 200, "salary", { income: true }), accountId: "other" },
            entry("future", "2026-11-30T23:30:00Z", 100, "food"),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, { accounts: ["checking"] });
        expect(flow.deposits[0]?.amount).toBe(210);
        expect(flow.days.at(-1)?.spent).toBe(1.25);
        expect(headlineOf(flow, { incomeTracking: true, view: "net" })).toMatchObject({
            kind: "sinceDeposit",
            summary: { fromDayStart: false, income: 110, spent: 186.25, net: -76.25 },
        });
        expect(flow.sinceDeposit?.entries.map((row) => row.id)).toEqual(["after", "refund", "today"]);
    });

    it("keeps an income reversal in net without resetting the spending window", () => {
        const ledger = ledgerOf([
            entry("pay", "2026-11-28T09:00:00Z", 100, "salary", { income: true }),
            entry("lunch", "2026-11-28T10:00:00Z", 12, "food"),
            entry("correction", "2026-11-29T09:00:00Z", -10, "salary", { income: true }),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, ALL);
        expect(flow.sinceDeposit).toMatchObject({ day: "2026-11-28", spent: 12, net: 78 });
        expect(flow.days.at(-1)?.net).toBe(78);
    });

    it("uses the entire deposit day when an expense and deposit have indistinguishable times", () => {
        const ledger = ledgerOf([
            entry("yesterday", "2026-11-29T12:00:00Z", 80, "travel"),
            entry("morning", "2026-11-30T08:00:00Z", 1.97, "food"),
            entry("pay", "2026-11-30T12:00:00Z", 10, "salary", { income: true }),
            entry("coffee", "2026-11-30T12:00:00Z", 2.01, "food"),
        ]);
        expect(runningNetOf(ledger, NOVEMBER, ALL).sinceDeposit).toMatchObject({
            fromDayStart: true,
            income: 10,
            spent: 3.98,
            net: 6.02,
        });
    });

    it("excludes transfers from income, spending and the series", () => {
        const transfer = transferRow({
            date: Date.parse("2026-11-03T12:00:00Z"),
            localId: "move",
            day: Date.parse("2026-11-03T12:00:00Z"),
            fromAccountId: "checking",
            fromAmount: 999,
            fromAmountUsd: 999,
            fromCurrency: "USD",
            toAccountId: "savings",
            toAmount: 999,
            toAmountUsd: 999,
            toCurrency: "USD",
        });
        const plain = ledgerOf(
            [
                entry("pay", "2026-11-01T12:00:00Z", 100, "salary", { income: true }),
                entry("food", "2026-11-02T12:00:00Z", 40, "food"),
            ],
            []
        );
        const withTransfer = ledgerOf(
            [
                entry("pay", "2026-11-01T12:00:00Z", 100, "salary", { income: true }),
                entry("food", "2026-11-02T12:00:00Z", 40, "food"),
            ],
            [transfer]
        );
        const a = runningNetOf(plain, NOVEMBER, ALL);
        const b = runningNetOf(withTransfer, NOVEMBER, ALL);

        expect([b.income, b.spent, b.kept]).toEqual([100, 40, 60]);
        expect(b.days.map((day) => day.net)).toEqual(a.days.map((day) => day.net));
    });

    it("credits each split category while showing one purchase on its day", () => {
        const ledger = prepareLedger(
            ledgerBooks({
                categories: [category("food", "Food"), category("travel", "Travel")],
                transactions: [entry("buy", "2026-11-05T12:00:00Z", 100, "food")],
                transactionSplits: ["food", "travel"].map((categoryId, sortOrder) =>
                    transactionSplitRow({
                        localId: categoryId,
                        transactionId: "buy",
                        amount: sortOrder === 0 ? 60 : 40,
                        categoryId,
                        sortOrder,
                    })
                ),
            }),
            NOW
        );
        const flow = runningNetOf(ledger, NOVEMBER, ALL);
        expect(flow.categories.map(({ id, amount }) => [id, amount])).toEqual([
            ["food", 60],
            ["travel", 40],
        ]);
        expect(waterfallOf(ledger, NOVEMBER, ALL, true).categories).toEqual(flow.categories);
        expect(flow.days.flatMap((day) => day.entries.map((each) => each.amount))).toEqual([100]);
    });

    it("keeps the running series when a later refund cancels the entire purchase", () => {
        const ledger = ledgerOf([
            entry("buy", "2026-11-03T12:00:00Z", 100, "food"),
            entry("refund", "2026-11-04T12:00:00Z", -100, "food"),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, ALL);
        expect(flow.days.slice(2, 4).map((day) => day.net)).toEqual([-100, 0]);
        for (const incomeTracking of [true, false]) {
            expect(headlineOf(flow, { incomeTracking, view: "net" }).kind).not.toBe("empty");
        }
    });

    it("clips Monday weeks to the period and uses the same first week for the headline", () => {
        const ledger = ledgerOf([
            entry("sun", "2026-11-01T12:00:00Z", 20, "food"),
            entry("mon", "2026-11-02T12:00:00Z", 80, "food"),
        ]);
        const flow = runningNetOf({ ...ledger, firstWeekday: 2 }, NOVEMBER, ALL);
        expect(flow.weeks[0]).toMatchObject({ from: "2026-11-01", to: "2026-11-01", spent: 20 });
        expect(flow.weeks[1]).toMatchObject({ from: "2026-11-02", to: "2026-11-08", spent: 80 });
        expect(flow.weeks.at(-1)).toMatchObject({ from: "2026-11-30", to: "2026-11-30" });
        expect(flow.firstWeekShare).toBe(0.2);
    });

    it("nets a refund against spending without counting it as income", () => {
        const ledger = ledgerOf([
            entry("pay", "2026-11-01T12:00:00Z", 100, "salary", { income: true }),
            entry("buy", "2026-11-03T12:00:00Z", 100, "food"),
            entry("refund", "2026-11-04T12:00:00Z", -30, "food"),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, ALL);
        const waterfall = waterfallOf(ledger, NOVEMBER, ALL, true);

        expect([flow.income, flow.spent, flow.kept]).toEqual([100, 70, 30]);
        expect(flow.days.find((day) => day.day === "2026-11-04")?.entries[0]?.amount).toBe(-30);
        expect(flow.days.find((day) => day.day === "2026-11-04")?.net).toBe(30);
        expect(waterfall.categories.map((item) => [item.id, item.amount])).toEqual([["food", 70]]);
        expect(waterfall.bars.map((bar) => [bar.kind, bar.amount, bar.start, bar.end])).toEqual([
            ["income", 100, 0, 100],
            ["category", 70, 100, 30],
            ["kept", 30, 0, 30],
        ]);
    });

    it("retains the negative domain when spending exceeds income", () => {
        const ledger = ledgerOf([
            entry("pay", "2026-11-01T12:00:00Z", 100, "salary", { income: true }),
            entry("rent", "2026-11-02T12:00:00Z", 120, "food"),
            entry("trip", "2026-11-03T12:00:00Z", 30, "travel"),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, ALL);
        const waterfall = waterfallOf(ledger, NOVEMBER, ALL, true);

        expect([flow.income, flow.spent, flow.kept]).toEqual([100, 150, -50]);
        expect(flow.days.at(-1)?.net).toBe(-50);
        expect(headlineOf(flow, { incomeTracking: true, view: "waterfall" })).toEqual({
            amount: 50,
            income: 100,
            kind: "deficit",
            spent: 150,
        });
        expect(waterfall.bars.at(-1)).toMatchObject({ amount: -50, end: -50, kind: "kept" });
    });

    it("scales spending steps independently of hidden income and kept totals", () => {
        const ledger = ledgerOf([
            entry("pay", "2026-11-01T12:00:00Z", 5000, "salary", { income: true }),
            entry("food", "2026-11-02T12:00:00Z", 80, "food"),
            entry("travel", "2026-11-03T12:00:00Z", 20, "travel"),
        ]);
        expect(boundsOf(waterfallOf(ledger, NOVEMBER, ALL, false))).toEqual({ min: 0, max: 100 });
    });

    it("orders waterfall steps by category and agrees on the kept total", () => {
        const ledger = ledgerOf([
            entry("pay", "2026-11-01T12:00:00Z", 1500, "salary", { income: true }),
            entry("rent", "2026-11-02T12:00:00Z", 700, "food"),
            entry("food", "2026-11-03T12:00:00Z", 300, "travel"),
            entry("trip", "2026-11-04T12:00:00Z", 100, "travel"),
        ]);
        const waterfall = waterfallOf(ledger, NOVEMBER, ALL, true);

        expect(waterfall.bars.map((bar) => [bar.kind, bar.categoryId ?? bar.id, bar.amount])).toEqual([
            ["income", "income", 1500],
            ["category", "food", 700],
            ["category", "travel", 400],
            ["kept", "kept", 400],
        ]);
        expect(waterfall.bars.at(-1)?.end).toBe(waterfall.kept);
        expect(
            headlineOf(runningNetOf(ledger, NOVEMBER, ALL), {
                incomeTracking: true,
                view: "waterfall",
            })
        ).toMatchObject({ categoryId: "food", kind: "afterCategory", percent: 0.5 });
    });

    it("describes running spending and weekly totals when income tracking is off", () => {
        const ledger = ledgerOf([
            entry("first", "2026-11-01T12:00:00Z", 80, "food"),
            entry("second", "2026-11-08T12:00:00Z", 20, "travel"),
        ]);
        const flow = runningNetOf({ ...ledger, firstWeekday: 1 }, NOVEMBER, ALL);

        expect(flow.hasDeposits).toBe(false);
        expect(flow.days.at(-1)?.cumulativeSpent).toBe(100);
        expect(flow.weeks.map((week) => [week.from, week.to, week.spent, week.toDate])).toEqual([
            ["2026-11-01", "2026-11-07", 80, 80],
            ["2026-11-08", "2026-11-14", 20, 100],
            ["2026-11-15", "2026-11-21", 0, 100],
            ["2026-11-22", "2026-11-28", 0, 100],
            ["2026-11-29", "2026-11-30", 0, 100],
        ]);
        expect(headlineOf(flow, { incomeTracking: false, view: "net" })).toEqual({
            amount: 100,
            kind: "incomeOff",
            weekShare: 0.8,
        });
    });
});
