import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { categoryRow, ledgerBooks, transactionRow, transferRow } from "@/lib/test-ledger";

import { depositGroupsOf, headlineOf, runningNetOf, salaryDepositsOf, waterfallOf } from "./model";

const NOW = Date.parse("2026-11-30T23:00:00Z");
const NOVEMBER = periodOf("2026-11", 1);
const ALL = { accounts: [] } as const;

let sequence = 0;
const envelope = (localId: string) => {
    sequence += 1;
    return { deletedAt: null, deviceId: "device", localId, seq: sequence, updatedAt: 0, userId: "owner" };
};

const category = (localId: string, name: string) => categoryRow({ ...envelope(localId), color: "#888888", name });

const entry = (localId: string, iso: string, amount: number, categoryId: string, fields: { income?: boolean } = {}) =>
    transactionRow({
        ...envelope(localId),
        accountId: "checking",
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(iso),
        day: Date.parse(iso),
        income: fields.income ?? false,
        note: localId,
    });

const ledgerOf = (
    transactions: ReturnType<typeof transactionRow>[],
    transfers = [transferRow({ ...envelope("move") })]
) =>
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
        expect(flow.belowDeposit).toEqual({ amount: 20, day: "2026-11-10", windowIndex: 0 });
        expect(headlineOf(flow, { incomeTracking: true, usual: null, view: "net" })).toMatchObject({
            amount: 20,
            first: true,
            kind: "beyond",
            salary: true,
        });
    });

    it("excludes transfers from income, spending and the series", () => {
        const transfer = transferRow({
            ...envelope("move"),
            date: Date.parse("2026-11-03T12:00:00Z"),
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
        expect(headlineOf(flow, { incomeTracking: true, usual: null, view: "net" })).toEqual({
            amount: 50,
            income: 100,
            kind: "deficit",
            spent: 150,
        });
        expect(waterfall.bars.at(-1)).toMatchObject({ amount: -50, end: -50, kind: "kept" });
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
                usual: null,
                view: "waterfall",
            })
        ).toMatchObject({ categoryId: "food", kind: "afterCategory", percent: 0.5 });
    });

    it("describes running spending and weekly totals when income tracking is off", () => {
        const ledger = ledgerOf([
            entry("first", "2026-11-01T12:00:00Z", 80, "food"),
            entry("second", "2026-11-08T12:00:00Z", 20, "travel"),
        ]);
        const flow = runningNetOf(ledger, NOVEMBER, ALL);

        expect(flow.hasDeposits).toBe(false);
        expect(flow.days.at(-1)?.cumulativeSpent).toBe(100);
        expect(flow.weeks.map((week) => [week.from, week.to, week.spent, week.toDate])).toEqual([
            ["2026-11-01", "2026-11-07", 80, 80],
            ["2026-11-08", "2026-11-14", 20, 100],
            ["2026-11-15", "2026-11-21", 0, 100],
            ["2026-11-22", "2026-11-28", 0, 100],
            ["2026-11-29", "2026-11-30", 0, 100],
        ]);
        expect(headlineOf(flow, { incomeTracking: false, usual: null, view: "net" })).toEqual({
            amount: 100,
            kind: "incomeOff",
            weekShare: 0.8,
        });
    });
});
