import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { buildBurndown } from "./budget-burndown";
import { budgetNextStep, isCalendarMonth } from "./budget-next-step";

const at = (month: number, day: number, hours = 0): Date => new Date(2026, month - 1, day, hours);

const APRIL: BudgetWindow = { end: at(5, 1), start: at(4, 1) };

function daily(amount: number, days: number): ExpenseContribution[] {
    return Array.from({ length: days }, (_, index) => ({
        amount,
        categoryId: null,
        date: at(4, index + 1, 12),
        parentId: null,
    }));
}

function stepFor(rows: ExpenseContribution[], limit: number, today: number, { exact = true, window = APRIL } = {}) {
    const spent = rows.reduce((sum, { amount }) => sum + amount, 0);
    const burndown = buildBurndown(rows, { limit, now: at(4, today, 18), window });
    return budgetNextStep({ exact, overBudget: spent > limit, window }, burndown, {
        closed: false,
        perDay: spent > limit ? null : 1,
    });
}

describe("the day a budget may run out", () => {
    it("is the day the balance reaches zero, not the day after", () => {
        // 200 left at 40 a day: days 21 to 25 use it up.
        expect(stepFor(daily(40, 20), 1000, 20)).toStrictEqual({ kind: "tight", runOut: at(4, 25) });
    });

    it("rounds a part of a day up to the day it happens on", () => {
        expect(stepFor(daily(40, 20), 1010, 20)).toStrictEqual({ kind: "tight", runOut: at(4, 26) });
    });

    it("stays inside the period when it falls on the last day", () => {
        expect(stepFor(daily(40, 29), 1199, 29)).toStrictEqual({ kind: "tight", runOut: at(4, 30) });
        expect(stepFor(daily(40, 29), 1200, 29)).toStrictEqual({ kind: "pace", left: 0 });
    });

    it("gives no date once nothing is left to spread over the days ahead", () => {
        expect(stepFor(daily(40, 20), 800, 20)).toBeNull();
    });
});

describe("the day that took a budget over", () => {
    it("is the crossing day, not today or the day the limit was reached", () => {
        // Day 20 lands on the limit exactly; day 21 goes past it.
        expect(stepFor(daily(40, 24), 800, 24)).toStrictEqual({ day: at(4, 21), kind: "over" });
    });

    it("is not a day that lands on the limit but sums a hair past it", () => {
        const rows = [1, 31.01, 1].map((amount, index) => ({
            amount,
            categoryId: null,
            date: at(4, 19 + index, 12),
            parentId: null,
        }));
        expect(stepFor(rows, 32.01, 21)).toStrictEqual({ day: at(4, 21), kind: "over" });
    });

    it("is unknown while an entry has no rate, since the real crossing may be earlier", () => {
        expect(stepFor(daily(40, 24), 800, 24, { exact: false })).toBeNull();
    });

    it("is counted in the ledger's zone", () => {
        const zone = namedZone("Asia/Tokyo");
        if (zone === null) {
            throw new Error("no zone data for Asia/Tokyo");
        }
        const tokyo = zonedCalendar(zone);
        const window: BudgetWindow = { end: tokyo.at(2026, 4, 1), start: tokyo.at(2026, 3, 1), zone };
        const late = { amount: 900, categoryId: null, date: tokyo.at(2026, 3, 10, 23), parentId: null };
        const burndown = buildBurndown([late], { limit: 800, now: tokyo.at(2026, 3, 12), window });

        const step = budgetNextStep({ exact: true, overBudget: true, window }, burndown, {
            closed: false,
            perDay: null,
        });
        expect(step).toStrictEqual({ day: tokyo.at(2026, 3, 10), kind: "over" });
    });
});

describe("the name of the period", () => {
    it("is a month's only when the period is that calendar month", () => {
        expect(isCalendarMonth(APRIL, BUDGET_TYPE.month)).toBe(true);
        expect(isCalendarMonth({ end: at(5, 25), start: at(4, 25) }, BUDGET_TYPE.month)).toBe(false);
        expect(isCalendarMonth({ end: at(4, 8), start: at(4, 1) }, BUDGET_TYPE.week)).toBe(false);
    });
});
