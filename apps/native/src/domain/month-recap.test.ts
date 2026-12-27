import { COUNTED_WHOLE, schedulesByPurchase } from "@outlayr/money/installments-by-month";
import type { PartsByEntry } from "@outlayr/money/split";
import { partsByEntry } from "@outlayr/money/split";
import { buildRateTable } from "@outlayr/money/valuation";
import { describe, expect, it } from "vite-plus/test";

import { probeIn } from "./dst-probe";
import type { CategoryMeta } from "./insights";
import { monthRecap } from "./month-recap";
import type { RecapRow } from "./month-recap";

const at = (year: number, month: number, day: number, hour = 12, minute = 0): Date =>
    new Date(year, month - 1, day, hour, minute);

const NOW = at(2026, 11, 3);

function row(overrides: Partial<RecapRow> = {}): RecapRow {
    return {
        amount: 10,
        amountUsd: 10,
        categoryId: null,
        currency: "USD",
        date: at(2026, 10, 5),
        id: "row",
        income: false,
        parentId: null,
        ...overrides,
    };
}

function recap(
    rows: RecapRow[],
    displayCurrency = "USD",
    rates = buildRateTable([]),
    parts: PartsByEntry = new Map(),
    schedules = COUNTED_WHOLE
) {
    return monthRecap({
        categoriesById: new Map(),
        month: at(2026, 10, 15),
        now: NOW,
        parts,
        rows,
        schedules,
        valuation: { displayCurrency, rates },
    });
}

describe("monthRecap money", () => {
    const rates = buildRateTable([
        { date: "2026-10-05", quote: "VES", rate: 36 },
        { date: "2026-11-02", quote: "VES", rate: 40 },
    ]);

    it("prices foreign spending at the entry's rate and at today's", () => {
        const result = recap([row({ amount: 10, amountUsd: 10, currency: "USD" })], "VES", rates);
        expect(result.spent).toBe(360);
        expect(result.spentAtTodayRate).toBe(400);
        expect(result.inflation).toBe(40);
    });

    it("leaves display-currency spending out of the inflation line", () => {
        const result = recap([row({ amount: 500, amountUsd: 13.88, currency: "VES" })], "VES", rates);
        expect(result.spent).toBe(500);
        expect(result.inflation).toBeNull();
    });

    it("leaves an expense with no rate out of spent and marks the month inexact", () => {
        const result = recap([row({ amount: 100, amountUsd: null, currency: "VES" })]);
        expect(result.spent).toBe(0);
        expect(result.exact).toBe(false);
        expect(result.inflation).toBeNull();
    });

    it("compares against the previous month and ignores income", () => {
        const result = recap([
            row({ amount: 100, amountUsd: 100, date: at(2026, 9, 20) }),
            row({ amount: 150, amountUsd: 150 }),
            row({ amount: 900, amountUsd: 900, income: true }),
        ]);
        expect(result.spent).toBe(150);
        expect(result.priorSpent).toBe(100);
        expect(result.spentChange).toBe(0.5);
    });

    it("prices only the installments due in the month, at the purchase's rate and at today's", () => {
        const bought = row({ amount: 300, amountUsd: 300, date: at(2026, 7, 20), id: "laptop" });
        const later = row({ amount: 90, amountUsd: 90, date: at(2026, 10, 10), id: "phone" });
        const due = (planId: string, sequence: number, dueDate: Date) => ({ amount: 100, dueDate, planId, sequence });
        const schedules = schedulesByPurchase(
            [bought, later].map(({ id }) => ({ currency: "USD", id, transactionId: id })),
            [
                due("laptop", 1, at(2026, 8, 5)),
                due("laptop", 2, at(2026, 9, 5)),
                due("laptop", 3, at(2026, 10, 5)),
                due("phone", 1, at(2026, 11, 10)),
            ],
            [bought, later]
        );
        const moved = buildRateTable([
            { date: "2026-07-20", quote: "VES", rate: 30 },
            { date: "2026-10-05", quote: "VES", rate: 36 },
            { date: "2026-11-02", quote: "VES", rate: 40 },
        ]);
        const result = recap([bought, later], "VES", moved, new Map(), schedules);
        expect(result.spent).toBe(3000);
        expect(result.priorSpent).toBe(3000);
        expect(result.spentAtTodayRate).toBe(4000);
        expect(result.inflation).toBe(1000);
        expect(result.entries).toBe(1);
    });

    it("is not quiet when only an older purchase's installment falls in the month", () => {
        const bought = row({ amount: 300, amountUsd: 300, date: at(2026, 7, 20), id: "laptop" });
        const due = (sequence: number, dueDate: Date) => ({ amount: 100, dueDate, planId: "laptop", sequence });
        const schedules = schedulesByPurchase(
            [{ currency: "USD", id: "laptop", transactionId: "laptop" }],
            [due(1, at(2026, 8, 5)), due(2, at(2026, 10, 5)), due(3, at(2026, 11, 5))],
            [bought]
        );
        const result = recap([bought], "USD", buildRateTable([]), new Map(), schedules);
        expect(result.entries).toBe(0);
        expect(result.spent).toBe(100);
        expect(result.quiet).toBe(false);
    });
});

describe("monthRecap days", () => {
    it("counts a day once and keeps the month's edge entries to their own month", () => {
        const result = recap([
            row({ date: at(2026, 9, 30, 23, 50) }),
            row({ date: at(2026, 10, 1, 0, 10) }),
            row({ date: at(2026, 10, 1, 18) }),
            row({ date: at(2026, 10, 31, 23, 30), income: true }),
            row({ date: at(2026, 11, 1, 0, 5) }),
        ]);
        expect(result.daysInMonth).toBe(31);
        expect(result.daysLogged).toBe(2);
        expect(result.entries).toBe(3);
        expect([result.days[0], result.days[30], result.days[15]]).toStrictEqual([true, true, false]);
    });

    it("counts a split entry once and credits its parts to the parent", () => {
        const meta = (id: string, parentId: string | null, name: string | null): CategoryMeta => ({
            color: null,
            emoji: null,
            icon: null,
            id,
            income: false,
            name,
            parentId,
        });
        const result = monthRecap({
            categoriesById: new Map<string, CategoryMeta>([
                ["food", meta("food", null, "Food")],
                ["groceries", meta("groceries", "food", null)],
                ["dining", meta("dining", "food", null)],
            ]),
            month: at(2026, 10, 15),
            now: NOW,
            parts: partsByEntry([
                { amount: 70, categoryId: "groceries", transactionId: "dinner" },
                { amount: 30, categoryId: "dining", transactionId: "dinner" },
            ]),
            rows: [row({ amount: 100, categoryId: "food", id: "dinner" })],
            schedules: COUNTED_WHOLE,
            valuation: { displayCurrency: "USD", rates: buildRateTable([]) },
        });

        expect(result.entries).toBe(1);
        expect(result.spent).toBe(100);
        expect(result.daysLogged).toBe(1);
        expect(result.topCategories[0]).toMatchObject({ amount: 100, name: "Food" });
    });
});

describe("loggedDays across clock changes", () => {
    const inNewYork = (month: [number, number], moments: number[][]): { daysInMonth: number; logged: number[] } =>
        JSON.parse(probeIn("America/New_York", ["logged-days", JSON.stringify({ at: moments, month })]));

    it("keeps the 23-hour spring day and its neighbours apart", () => {
        const result = inNewYork(
            [2027, 2],
            [
                [2027, 2, 14, 0, 30],
                [2027, 2, 14, 23, 30],
                [2027, 2, 15, 0, 10],
                [2027, 2, 31, 23, 59],
            ]
        );
        expect(result).toStrictEqual({ daysInMonth: 31, logged: [14, 15, 31] });
    });

    it("counts 30 days in a month that holds the 25-hour fall day", () => {
        const result = inNewYork(
            [2026, 10],
            [
                [2026, 10, 1, 0, 30],
                [2026, 10, 1, 23, 30],
                [2026, 10, 30, 23, 59],
                [2026, 11, 1, 0, 0],
            ]
        );
        expect(result).toStrictEqual({ daysInMonth: 30, logged: [1, 30] });
    });
});
