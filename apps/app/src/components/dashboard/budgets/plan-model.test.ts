import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { projectYear } from "@outlayr/money/year-plan";
import type { YearPlanInput } from "@outlayr/money/year-plan";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "@/lib/dashboard-series-ledger";
import type { LedgerBooks } from "@/lib/ledger-books";
import type { Schedule, Seed } from "@/lib/recurring";
import { categoryRow, transactionRow, transactionSplitRow } from "@/lib/test-ledger";

import { monthOverPlan, trimPlan, yearGroupCell, yearPlanOf, yearSpendingCell } from "./plan-model";

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-11-10T15:00:00Z");

const envelope = (localId: string, seq: number) => ({
    deletedAt: null,
    deviceId: "device",
    localId,
    seq,
    updatedAt: 0,
    userId: "owner",
});

const category = (localId: string, seq: number) =>
    categoryRow({
        ...envelope(localId, seq),
        color: "#000000",
        name: localId,
    });

const entry = (localId: string, iso: string, amount: number, categoryId: string) =>
    transactionRow({
        ...envelope(localId, 1),
        accountId: "a",
        amount,
        amountUsd: amount,
        categoryId,
        date: at(iso),
        day: at(iso),
        recurringType: RECURRING_TYPE.none,
    });

const part = (transactionId: string, categoryId: string, amount: number, sortOrder: number) =>
    transactionSplitRow({
        ...envelope(`part-${transactionId}-${sortOrder}`, sortOrder),
        amount,
        categoryId,
        sortOrder,
        transactionId,
    });

const books: LedgerBooks = {
    accounts: [],
    appMeta: [{ key: "timeZone", value: "UTC" }],
    budgetPlans: [],
    budgets: [],
    categories: [category("food", 1), category("home", 2)],
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    savingsGoals: [],
    transactionSplits: [
        part("run", "food", 70, 0),
        part("run", "home", 30, 1),
        part("sub", "food", 70, 0),
        part("sub", "home", 30, 1),
    ],
    transactions: [entry("run", "2026-10-04T12:00:00Z", 100, "food")],
    transfers: [],
};

const schedule: Schedule = {
    carrier: null,
    chain: {
        anchor: 20,
        endDay: null,
        every: 1,
        start: at("2026-11-20T12:00:00Z"),
        type: RECURRING_TYPE.monthly,
    },
    due: [],
    id: "sub",
    key: "sub",
    name: "Sub",
    next: { at: at("2026-11-20T12:00:00Z"), day: "2026-11-20" },
    pause: null,
    perMonth: 100,
    seed: {
        accountId: "a",
        amount: 100,
        amountUsd: 100,
        categoryId: "food",
        currency: "USD",
        customColor: null,
        date: at("2026-11-20T12:00:00Z"),
        day: at("2026-11-20T12:00:00Z"),
        details: null,
        emoji: null,
        exchangeRate: null,
        exchangeRateType: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        income: false,
        localId: "sub",
        month: 0,
        note: "",
        onceRecurring: true,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.monthly,
    } satisfies Seed,
    startDay: "2026-11-20",
    state: "active",
    worth: 100,
};

describe("yearPlanOf with split entries", () => {
    const plan = yearPlanOf(prepareLedger(books, NOW), [schedule], [], 2026);

    it("keeps a late Caracas entry in December when the UTC date has crossed the year", () => {
        const instant = at("2027-01-01T02:00:00Z");
        const ledger = prepareLedger(
            {
                ...books,
                appMeta: [{ key: "timeZone", value: "America/Caracas" }],
                transactions: [entry("dinner", "2027-01-01T01:00:00Z", 40, "food")],
            },
            instant
        );
        const { projection } = yearPlanOf(ledger, [], [], 2026);
        expect(projection.months.at(-1)).toMatchObject({ status: "current", outActual: 40 });
    });

    it("splits the logged flow under each part's category", () => {
        expect(plan.input.flows.map((flow) => [flow.categoryId, flow.amount])).toStrictEqual([
            ["food", 70],
            ["home", 30],
        ]);
    });

    it("splits the scheduled charge by the seed's parts", () => {
        const totals = new Map<string, number>();
        for (const flow of plan.input.scheduled) {
            totals.set(flow.categoryId, (totals.get(flow.categoryId) ?? 0) + flow.amount);
        }
        expect([...totals]).toStrictEqual([
            ["food", 140],
            ["home", 60],
        ]);
    });
});

describe("annual plan footing", () => {
    const input: YearPlanInput = {
        budgets: new Map(),
        categories: [{ id: "food", income: false }],
        firstDayOfMonth: 1,
        flows: [
            { amount: 70, categoryId: "food", date: new Date(Date.UTC(2026, 0, 5, 12)), income: false },
            { amount: 150, categoryId: "food", date: new Date(Date.UTC(2026, 11, 5, 12)), income: false },
        ],
        goals: [],
        now: new Date(Date.UTC(2026, 11, 18, 12)),
        plans: new Map([
            [
                "food",
                new Map([
                    [202_601, 100],
                    [202_612, 100],
                ]),
            ],
        ]),
        scheduled: [],
        year: 2026,
        zone: { offsetAt: () => 0, timeZone: "UTC" },
    };
    const { months } = projectYear(input);
    const monthOf = (key: number) => {
        const month = months.find((candidate) => candidate.key === key);
        if (!month) {
            throw new Error(`month ${key} missing`);
        }
        return month;
    };
    const january = monthOf(202_601);
    const december = monthOf(202_612);

    it("trims each open month only down to its own actual without raising smaller plans", () => {
        const plan = (planned: number, actual: number) =>
            projectYear({
                ...input,
                now: new Date(Date.UTC(2026, 6, 15)),
                flows: [{ amount: actual, categoryId: "food", date: new Date(Date.UTC(2026, 6, 2)), income: false }],
                plans: new Map([
                    [
                        "food",
                        new Map([
                            [202_606, 300],
                            [202_607, planned],
                            [202_608, 200],
                            [202_609, 300],
                        ]),
                    ],
                ]),
            }).months;
        const august = new Map([[202_608, 150]]);
        expect(trimPlan(plan(50, 0), "food", 150, 202_608)).toMatchObject({ changes: august, saves: 50 });
        expect(trimPlan(plan(200, 210), "food", 150, 202_608)).toMatchObject({ changes: august, saves: 50 });
        expect(trimPlan(plan(200, 170), "food", 150, 202_608)).toMatchObject({
            changes: new Map([
                [202_607, 170],
                [202_608, 150],
            ]),
            saves: 80,
        });
    });

    it("keeps a half-unit overage in the spending reconciliation", () => {
        expect(monthOverPlan({ ...december, out: 100.5 })).toBe(0.5);
    });

    it("shows actual in a closed month and plan in the running month", () => {
        expect(january.status).toBe("closed");
        expect(yearSpendingCell(january, january.categories[0])).toBe(70);
        expect(yearSpendingCell(december, december.categories[0])).toBe(100);
        expect(yearGroupCell(december, december.categories[0])).toBe(150);
    });

    it("adds over plan so the December category cells reach the Spending row", () => {
        expect(december.status).toBe("current");
        expect(december.outPlanned).toBe(100);
        expect(december.out).toBe(150);
        expect(monthOverPlan(december)).toBe(50);
        const plannedCells = december.categories.reduce(
            (sum, cellEntry) => sum + (yearSpendingCell(december, cellEntry) ?? 0),
            0
        );
        expect(plannedCells + monthOverPlan(december)).toBe(december.out);
    });

    it("does not report over plan for a closed or future month", () => {
        expect(monthOverPlan(january)).toBe(0);
        const november = projectYear({ ...input, now: new Date(Date.UTC(2026, 10, 18, 12)) });
        const ahead = november.months.find((month) => month.key === 202_612);
        if (!ahead) {
            throw new Error("december missing");
        }
        expect(ahead.status).toBe("ahead");
        expect(monthOverPlan(ahead)).toBe(0);
    });
});
