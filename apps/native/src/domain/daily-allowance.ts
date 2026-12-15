import type { BudgetFigures } from "@outlayr/money/budget-figures";
import { spentForMain } from "@outlayr/money/budget-spent";
import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { BUDGET_TYPE, periodEnd, startOfPeriod } from "@outlayr/money/budget-window";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { leftPerDay } from "./budget-math";

const MS_PER_DAY = 86_400_000;

export function daysInMonthPeriod(now: Date, firstDayOfMonth: number, zone = DEVICE_ZONE): number {
    const start = startOfPeriod(now, BUDGET_TYPE.month, { firstDayOfMonth, firstWeekday: 1 }, zone);
    return Math.round((periodEnd(start, BUDGET_TYPE.month, zone).getTime() - start.getTime()) / MS_PER_DAY);
}

export function dailyAllowance(
    contributions: readonly ExpenseContribution[],
    { leftover, window }: Pick<BudgetFigures, "leftover" | "window">,
    now: Date,
    firstDayOfMonth: number
) {
    const zone = window.zone ?? DEVICE_ZONE;
    const { addDays, startOfDay } = zonedCalendar(zone);
    const days = daysInMonthPeriod(now, firstDayOfMonth, zone);
    return {
        perDay: leftover < 0 ? 0 : leftPerDay(leftover, window, now),
        periodEnd: addDays(window.start, days - 1),
        spentToday: spentForMain(contributions, startOfDay(now), now),
    };
}
