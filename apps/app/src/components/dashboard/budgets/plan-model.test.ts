import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "@/lib/dashboard-series-ledger";
import type { LedgerBooks } from "@/lib/ledger-books";
import type { Schedule, Seed } from "@/lib/recurring";
import { categoryRow, transactionRow, transactionSplitRow } from "@/lib/test-ledger";

import { yearPlanOf } from "./plan-model";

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
