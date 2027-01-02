import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { budgetDay } from "./budget-burndown";
import type { Burndown } from "./budget-burndown";

export type BudgetNextStep =
    | { kind: "over"; day: Date }
    | { kind: "pace"; left: number }
    | { kind: "tight"; runOut: Date };

/** Sums and quotients of cents miss by far less than this, and no currency has a unit this small. */
const EPSILON = 1e-6;

/** The day the forecast line reaches zero. Only for a forecast that ends below it. */
function runOutDay({ points, projectedBalance, totalDays }: Burndown): number | null {
    const last = points.at(-1);
    if (!last || projectedBalance === null || projectedBalance >= 0 || last.balance <= EPSILON) {
        return null;
    }
    const perDay = (last.balance - projectedBalance) / (totalDays - last.day);
    return last.day + Math.ceil(last.balance / perDay - EPSILON);
}

/** Null when there is nothing honest to say: a closed period, a missing rate, too early, or nothing spent yet. */
export function budgetNextStep(
    budget: { exact: boolean; overBudget: boolean; window: BudgetWindow },
    burndown: Burndown | null,
    { closed, perDay }: { closed: boolean; perDay: number | null }
): BudgetNextStep | null {
    if (closed || !budget.exact || burndown === null) {
        return null;
    }
    if (budget.overBudget) {
        const crossed = burndown.points.find(({ balance }) => balance < -EPSILON);
        return crossed ? { day: budgetDay(budget.window, crossed.day), kind: "over" } : null;
    }
    const { points, projectedBalance, runwayDay } = burndown;
    if (projectedBalance === null || runwayDay !== null || (points.at(-1)?.spent ?? 0) <= 0) {
        return null;
    }
    if (projectedBalance >= 0) {
        return { kind: "pace", left: projectedBalance };
    }
    const day = runOutDay(burndown);
    return day === null || perDay === null ? null : { kind: "tight", runOut: budgetDay(budget.window, day) };
}

/** True when the window is one calendar month, which a sentence can call by its name. */
export function isCalendarMonth({ start, zone = DEVICE_ZONE }: BudgetWindow, type: number): boolean {
    return type === BUDGET_TYPE.month && zonedCalendar(zone).parts(start.getTime()).date === 1;
}
