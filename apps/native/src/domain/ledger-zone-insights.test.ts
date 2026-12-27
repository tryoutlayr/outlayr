import { overallBudgetFigures } from "@outlayr/money/budget-figures";
import { BUDGET_TYPE, startOfPeriod } from "@outlayr/money/budget-window";
import { COUNTED_WHOLE } from "@outlayr/money/installments-by-month";
import { buildRateTable } from "@outlayr/money/valuation";
import { monthKeyAt, monthKeyWindow } from "@outlayr/money/year-plan";
import { namedZone } from "@outlayr/money/zoned-calendar";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { buildBurndown } from "./budget-burndown";
import { dailyAllowance } from "./daily-allowance";
import { bucketRanges, offsetForDate, windowStart } from "./insights";
import { cumulativeByDay, periodProgress } from "./insights-answers";
import { monthRecap } from "./month-recap";
import { monthSavings } from "./month-savings";
import { recapMonth } from "./recap-month";
import { recapWeek } from "./recap-week";
import { weekRecap } from "./week-recap";

beforeEach(() => {
    vi.stubEnv("TZ", "Europe/Madrid");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

const zone = namedZone("America/Caracas");
expect.assert(zone);
const valuation = { displayCurrency: "USD", rates: buildRateTable([]) };
const calendar = { firstDayOfMonth: 15, firstWeekday: 2, zone };

function expense(at: string, amount: number) {
    return {
        amount,
        amountUsd: amount,
        categoryId: null,
        currency: "USD",
        date: new Date(at),
        id: at,
        income: false,
        parentId: null,
    };
}

test("spending after midnight in Madrid still uses the last day of the Caracas budget", () => {
    const rows = [expense("2026-07-14T23:30+02:00", 10), expense("2026-07-15T00:30+02:00", 20)];
    const now = new Date("2026-07-15T01:00+02:00");
    const type = BUDGET_TYPE.month;
    const startDate = startOfPeriod(now, type, calendar, zone);
    const budget = {
        amount: 100,
        amountUsd: 100,
        currency: "USD",
        dateCreated: startDate,
        rollover: false,
        startDate,
        type,
    };
    const figures = overallBudgetFigures(budget, rows, { ...valuation, now, zone });
    expect(figures.window.start).toStrictEqual(new Date("2026-06-15T04:00Z"));
    expect(figures.window.end).toStrictEqual(new Date("2026-07-15T04:00Z"));
    expect(dailyAllowance(rows, figures, now, 15)).toStrictEqual({
        perDay: 70,
        periodEnd: new Date("2026-07-14T04:00Z"),
        spentToday: 30,
    });
    const midnight = new Date("2026-07-15T04:00Z");
    const next = overallBudgetFigures(budget, rows, { ...valuation, now: midnight, zone });
    expect(next.spent).toBe(0);
    expect(dailyAllowance(rows, next, midnight, 15).perDay).toBe(100 / 31);
});

test("insights, plan and daily series agree on the 15th at home midnight", () => {
    const before = new Date("2026-07-15T00:30+02:00");
    const start = new Date("2026-07-15T04:00Z");
    expect(offsetForDate("month", before, start, calendar)).toBe(-1);
    expect(windowStart("month", start, 0, calendar)).toStrictEqual(start);
    expect(monthKeyAt(before, 15, zone)).toBe(202_606);
    const window = monthKeyWindow(202_607, 15, zone);
    expect(window.start).toStrictEqual(start);
    const rows = [expense("2026-07-16T00:30+02:00", 10), expense("2026-07-16T04:00Z", 20)];
    const now = new Date("2026-07-16T04:01Z");
    const progress = periodProgress(window, now, false);
    expect(cumulativeByDay(rows, progress)).toStrictEqual([10, 30]);
    expect(buildBurndown(rows, { limit: 25, now, window }).runwayDate).toStrictEqual(new Date("2026-07-16T04:00Z"));
});

test("a Monday week keeps Sunday evening in its seventh slot after Madrid has moved on", () => {
    const now = new Date("2026-07-13T12:00+02:00");
    const week = recapWeek("2026-07-06", now, 2, zone);
    const rows = [
        expense("2026-07-06T00:30+02:00", 3),
        expense("2026-07-07T00:30+02:00", 7),
        expense("2026-07-13T00:30+02:00", 11),
        expense("2026-07-13T04:00Z", 17),
    ];
    const recap = weekRecap({
        categoriesById: new Map(),
        firstWeekday: 2,
        now,
        parts: new Map(),
        rows,
        schedules: COUNTED_WHOLE,
        valuation,
        week,
        zone,
    });
    expect(recap.daily).toStrictEqual([7, 0, 0, 0, 0, 0, 11]);
    expect(recap.days).toStrictEqual([true, false, false, false, false, false, true]);
    expect(recap.priorSpent).toBe(3);
});

test("December stays open through the first Madrid hours of New Year", () => {
    const row = expense("2027-01-01T00:30+01:00", 20);
    const december = bucketRanges("year", row.date, 0, calendar).at(-1);
    expect(december?.end).toStrictEqual(new Date("2027-01-01T04:00Z"));
    const now = new Date("2027-01-01T04:00Z");
    const month = recapMonth(undefined, now, zone);
    const recap = monthRecap({
        categoriesById: new Map(),
        month,
        now,
        parts: new Map(),
        rows: [row],
        schedules: COUNTED_WHOLE,
        valuation,
        zone,
    });
    expect(recap.spent).toBe(20);
    expect(recap.days.at(-1)).toBe(true);
});

test("the last Caracas evening expense reduces savings and carry for the month that just closed at home", () => {
    const month = new Date("2026-03-01T04:00Z");
    const now = new Date("2026-04-01T04:00Z");
    const contributions = [expense("2026-04-01T00:30+02:00", 25), expense("2026-04-01T04:00Z", 5)];
    const budget = {
        amount: 100,
        amountUsd: 100,
        currency: "USD",
        dateCreated: month,
        rollover: true,
        startDate: now,
        type: BUDGET_TYPE.month,
        categoryId: null,
        name: "Overall",
        overall: true,
        parentId: null,
    };
    const savings = monthSavings({
        budgets: [budget],
        categoryNames: new Map(),
        contributions,
        month,
        now,
        valuation,
        zone,
    });
    expect(savings.underBudgets).toBe(75);
    const current = overallBudgetFigures(budget, contributions, { ...valuation, now, zone });
    expect(current.carry).toBe(75);
    expect(current.spent).toBe(5);
});
