import { categoryBudgetFigures, overallBudgetFigures } from "@outlayr/money/budget-figures";
import type { BudgetFigures, StoredBudget } from "@outlayr/money/budget-figures";
import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { advanceBudgetWindow, BUDGET_TYPE, periodEnd, previousPeriodStart } from "@outlayr/money/budget-window";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { ProCost } from "./pro-plans";

const PRIOR_MONTHS = 3;
const MIN_PRIOR_MONTHS_WITH_SPEND = 2;
export const YEAR_MONTHS = 12;
const YEAR_NAMES = 3;

export interface SavingsBudget extends StoredBudget {
    categoryId: string | null;
    name: string;
    overall: boolean;
    parentId: string | null;
}

export interface MonthSavingsInput {
    zone?: LedgerZone;
    budgets: readonly SavingsBudget[];
    categoryNames: ReadonlyMap<string, string>;
    contributions: readonly ExpenseContribution[];
    month: Date;
    now: Date;
    valuation: { displayCurrency: string; rates: RateTable };
}

export interface CategoryDrop {
    amount: number;
    average: number;
    id: string;
    name: string;
}

export interface MonthSavings {
    budgetsKept: number;
    budgetsTotal: number;
    drop: CategoryDrop | null;
    hasBudgets: boolean;
    kept: number;
    /** What the overall budget had left when the calendar month closed, below 0 when over. Null when unknown. */
    overallLeft: number | null;
    overNames: string[];
    underBudgets: number;
}

const NOTHING: MonthSavings = {
    budgetsKept: 0,
    budgetsTotal: 0,
    drop: null,
    hasBudgets: false,
    kept: 0,
    overallLeft: null,
    overNames: [],
    underBudgets: 0,
};

function closedWindowOffset(
    budget: SavingsBudget,
    monthStart: Date,
    startDate: Date,
    now: Date,
    zone = DEVICE_ZONE
): number | null {
    const monthEndMs = zonedCalendar(zone).shiftMonthStart(monthStart, 1).getTime();
    let { start } = advanceBudgetWindow(startDate, budget.type, now, zone);
    let offset = 0;
    while (start.getTime() >= monthEndMs) {
        const previous = previousPeriodStart(start, budget.type, zone);
        if (previous.getTime() >= start.getTime()) {
            return null;
        }
        start = previous;
        offset -= 1;
    }
    const startsInMonth = start.getTime() >= monthStart.getTime();
    return startsInMonth && periodEnd(start, budget.type, zone).getTime() <= now.getTime() ? offset : null;
}

function monthFigures(budget: SavingsBudget, input: MonthSavingsInput, monthStart: Date): BudgetFigures | null {
    if (budget.type !== BUDGET_TYPE.month || budget.startDate === null) {
        return null;
    }
    const { contributions, now, valuation } = input;
    const periodOffset = closedWindowOffset(budget, monthStart, budget.startDate, now, input.zone);
    if (periodOffset === null) {
        return null;
    }
    const options = {
        displayCurrency: valuation.displayCurrency,
        now,
        periodOffset,
        rates: valuation.rates,
        zone: input.zone,
    };
    const figures = budget.overall
        ? overallBudgetFigures(budget, contributions, options)
        : categoryBudgetFigures(budget, contributions, options);
    const existed = budget.dateCreated === null || budget.dateCreated.getTime() <= figures.window.start.getTime();
    return existed && figures.spent > 0 ? figures : null;
}

function covers(outer: SavingsBudget, inner: SavingsBudget): boolean {
    if (inner.overall) {
        return false;
    }
    return outer.overall || (outer.categoryId !== null && outer.categoryId === inner.parentId);
}

function biggestDrop(
    input: MonthSavingsInput,
    monthStart: Date,
    skipped: ReadonlySet<string>,
    decimals: number
): CategoryDrop | null {
    const { parts } = zonedCalendar(input.zone ?? DEVICE_ZONE);
    const indexOf = (date: Date) => {
        const { year, month } = parts(date.getTime());
        return year * 12 + month;
    };
    const monthIndex = indexOf(monthStart);
    const byCategory = new Map<string, number[]>();
    const partial = new Set<string>();
    for (const row of input.contributions) {
        const topId = row.parentId ?? row.categoryId;
        const ago = monthIndex - indexOf(row.date);
        if (topId === null || ago < 0 || ago > PRIOR_MONTHS) {
            continue;
        }
        if (ago === 0 && row.unvalued) {
            partial.add(topId);
        }
        const months = byCategory.get(topId) ?? Array.from({ length: PRIOR_MONTHS + 1 }, () => 0);
        months[ago] = (months[ago] ?? 0) + row.amount;
        byCategory.set(topId, months);
    }

    let best: CategoryDrop | null = null;
    for (const [id, [spent = 0, ...before]] of byCategory) {
        const name = input.categoryNames.get(id);
        const monthsWithSpend = before.filter((amount) => amount > 0).length;
        // Spending the month leaves out would read as money not spent.
        if (
            name === undefined ||
            skipped.has(id) ||
            partial.has(id) ||
            spent <= 0 ||
            monthsWithSpend < MIN_PRIOR_MONTHS_WITH_SPEND
        ) {
            continue;
        }
        const average = roundMoney(before.reduce((sum, amount) => sum + amount, 0) / PRIOR_MONTHS, decimals);
        const amount = roundMoney(average - spent, decimals);
        if (amount > 0 && (best === null || amount > best.amount)) {
            best = { amount, average, id, name };
        }
    }
    return best;
}

export function monthSavings(input: MonthSavingsInput): MonthSavings {
    const { firstOfMonth, shiftMonthStart } = zonedCalendar(input.zone ?? DEVICE_ZONE);
    const monthStart = firstOfMonth(input.month);
    if (shiftMonthStart(monthStart, 1).getTime() > input.now.getTime()) {
        return NOTHING;
    }

    const decimals = decimalsFor(input.valuation.displayCurrency);
    const counted = input.budgets.flatMap((budget) => {
        const figures = monthFigures(budget, input, monthStart);
        return figures === null ? [] : [{ budget, figures }];
    });
    // A budget that leaves money out may have gone over, so it is neither kept nor over.
    const kept = counted.filter(({ figures }) => figures.exact && !figures.overBudget);
    const standing = kept.filter(({ budget }) => !kept.some((other) => covers(other.budget, budget)));
    const underBudgets = roundMoney(
        standing.reduce((sum, { figures }) => sum + Math.max(0, figures.limit - figures.spent), 0),
        decimals
    );
    const skipped = new Set(
        counted
            .flatMap(({ budget }) => (budget.overall ? [] : [budget.categoryId, budget.parentId]))
            .filter((id) => id !== null)
    );
    const drop = biggestDrop(input, monthStart, skipped, decimals);

    const overall = counted.find(({ budget }) => budget.overall)?.figures;

    return {
        budgetsKept: kept.length,
        budgetsTotal: counted.length,
        drop,
        hasBudgets: input.budgets.some((budget) => budget.type === BUDGET_TYPE.month),
        kept: roundMoney(underBudgets + (drop?.amount ?? 0), decimals),
        // A budget that starts mid-month closes on another day, so no month "ended" with what it had left.
        overallLeft:
            overall?.exact && overall.window.start.getTime() === monthStart.getTime()
                ? roundMoney(overall.leftover, decimals)
                : null,
        overNames: counted.filter(({ figures }) => figures.overBudget).map(({ budget }) => budget.name),
        underBudgets,
    };
}

export function proRowCost(kept: number, cost: ProCost | null, displayCurrency: string): number | null {
    return cost !== null && cost.currency === displayCurrency && kept > cost.monthly ? cost.monthly : null;
}

/** A budget that carries over owes its limit to every month since it was created, and to the one it was created in. */
export function savingsReadStart(
    firstMonth: Date,
    budgets: readonly Pick<StoredBudget, "dateCreated" | "rollover" | "type">[],
    zone = DEVICE_ZONE
): Date {
    const { firstOfMonth, shiftMonthStart } = zonedCalendar(zone);
    let from = shiftMonthStart(firstOfMonth(firstMonth), -PRIOR_MONTHS);
    for (const { dateCreated, rollover, type } of budgets) {
        if (rollover && type === BUDGET_TYPE.month && dateCreated !== null) {
            const carriedFrom = shiftMonthStart(firstOfMonth(dateCreated), -1);
            from = carriedFrom < from ? carriedFrom : from;
        }
    }
    return from;
}

export interface YearSavings {
    belowAverage: number;
    belowNames: string[];
    from: Date;
    kept: number;
    monthsUnder: number;
    to: Date;
}

export function yearSavings(input: Omit<MonthSavingsInput, "month">): YearSavings {
    const { firstOfMonth, shiftMonthStart } = zonedCalendar(input.zone ?? DEVICE_ZONE);
    const to = shiftMonthStart(firstOfMonth(input.now), -1);
    const from = shiftMonthStart(to, 1 - YEAR_MONTHS);
    const decimals = decimalsFor(input.valuation.displayCurrency);
    let kept = 0;
    let belowAverage = 0;
    let monthsUnder = 0;
    const dropped = new Map<string, { amount: number; name: string }>();
    for (let ago = 0; ago < YEAR_MONTHS; ago += 1) {
        const month = monthSavings({ ...input, month: shiftMonthStart(to, -ago) });
        kept += month.underBudgets;
        if (month.budgetsTotal > 0 && month.budgetsKept === month.budgetsTotal) {
            monthsUnder += 1;
        }
        if (month.drop !== null) {
            belowAverage += month.drop.amount;
            const earlier = dropped.get(month.drop.id)?.amount ?? 0;
            dropped.set(month.drop.id, { amount: earlier + month.drop.amount, name: month.drop.name });
        }
    }
    const belowNames = [...dropped.values()]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, YEAR_NAMES)
        .map(({ name }) => name);
    return {
        belowAverage: roundMoney(belowAverage, decimals),
        belowNames,
        from,
        kept: roundMoney(kept, decimals),
        monthsUnder,
        to,
    };
}
