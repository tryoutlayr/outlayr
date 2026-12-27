import { fixedOffset, wallNoon } from "@outlayr/money/ledger-zone";
import { allocationsFor, partsByEntry } from "@outlayr/money/split";
import { limitIn } from "@outlayr/money/valuation";
import {
    LOOKBACK_MONTHS,
    monthKey,
    monthKeyAt,
    monthKeyParts,
    monthKeyWindow,
    monthlyLimit,
    projectYear,
    shiftMonthKey,
    UNCATEGORIZED_IN,
    UNCATEGORIZED_OUT,
    yearMonthKeys,
} from "@outlayr/money/year-plan";
import type {
    CategoryMonth,
    MonthKey,
    MonthProjection,
    PlanFlow,
    PlanGoal,
    YearPlanInput,
    YearProjection,
} from "@outlayr/money/year-plan";

import { accountRows } from "@/components/dashboard/accounts/model";
import { goalViews } from "@/components/dashboard/goals/model";
import type { GoalView } from "@/components/dashboard/goals/model";
import { useRecurringData } from "@/components/dashboard/recurring/data";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { leftOutBetween, NEUTRAL_COLOR, startOfDay } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { addDays } from "@/lib/ledger";
import { chargesIn, isActive } from "@/lib/recurring";
import type { Schedule } from "@/lib/recurring";

export interface PlanCategoryMeta {
    color: string;
    id: string;
    income: boolean;
    name: string | null;
    /** False for the uncategorized buckets, which have no category row to hang a plan on. */
    plannable: boolean;
}

export interface PlanGoalMeta {
    id: string;
    name: string;
    perMonth: number;
    target: number;
    targetDay: string | null;
}

export interface YearPlan {
    categories: ReadonlyMap<string, PlanCategoryMeta>;
    currentKey: MonthKey;
    goals: ReadonlyMap<string, PlanGoalMeta>;
    input: YearPlanInput;
    leftOutIn: (period: { from: string; to: string }, key?: MonthKey) => number;
    projection: YearProjection;
}

// Plan dates are ledger calendar days. Interpret them on the same wall clock on the server and in the browser.
const PLAN_ZONE = { timeZone: "UTC", offsetAt: fixedOffset(0) };

export const monthKeyOf = (periodKey: string): MonthKey =>
    monthKey(Number(periodKey.slice(0, 4)), Number(periodKey.slice(5, 7)) - 1);

export function periodKeyOfMonth(key: MonthKey): string {
    const { monthIndex, year } = monthKeyParts(key);
    return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function upcomingCharges(schedule: Schedule, ledger: Ledger, through: string) {
    const { next } = schedule;
    if (!isActive(schedule) || next === null || next.day > through) {
        return [];
    }
    const later = chargesIn(
        { ...schedule.chain, start: next.at + ledger.offsetAt(next.at) },
        addDays(next.day, 1),
        through,
        ledger.offsetAt
    );
    return [next, ...later].filter((charge) => charge.day > ledger.today);
}

/**
 * Everything the projection reads for `year`, valued into the ledger's currency. Logged entries reach six months
 * behind the running month so each category has a typical month to fall back on.
 */
export function yearPlanOf(
    ledger: Ledger,
    schedules: readonly Schedule[],
    savings: readonly GoalView[],
    year: number
): YearPlan {
    const { firstDayOfMonth } = ledger;
    const now = new Date(`${ledger.today}T23:59:59.999Z`);
    const currentKey = monthKeyAt(now, firstDayOfMonth, PLAN_ZONE);
    const opensDay = (key: MonthKey) => isoDay(monthKeyWindow(key, firstDayOfMonth, PLAN_ZONE).start);
    const habitFrom = opensDay(shiftMonthKey(currentKey, -LOOKBACK_MONTHS));
    const habitTo = opensDay(currentKey);
    const yearFrom = opensDay(monthKey(year, 0));
    const lookback = habitFrom < yearFrom ? habitFrom : yearFrom;
    const yearEnd = addDays(isoDay(monthKeyWindow(monthKey(year, 11), firstDayOfMonth, PLAN_ZONE).end), -1);

    // Server seeds and live collections can enumerate the same categories in different orders.
    const filed = new Map(
        ledger.books.categories
            .filter((row) => row.deletedAt === null)
            .toSorted((a, b) => a.sortOrder - b.sortOrder || a.seq - b.seq || a.localId.localeCompare(b.localId, "en"))
            .map((row) => [row.localId, row])
    );
    const topLevel = (categoryId: string | null, income: boolean): string => {
        const row = categoryId === null ? undefined : filed.get(categoryId);
        if (!row) {
            return income ? UNCATEGORIZED_IN : UNCATEGORIZED_OUT;
        }
        return row.parentId !== null && filed.has(row.parentId) ? row.parentId : row.localId;
    };

    const meta = new Map<string, PlanCategoryMeta>();
    for (const row of filed.values()) {
        if (row.parentId === null || !filed.has(row.parentId)) {
            meta.set(row.localId, {
                color: row.color ?? NEUTRAL_COLOR,
                id: row.localId,
                income: row.income,
                name: row.name,
                plannable: true,
            });
        }
    }
    for (const [id, income] of [
        [UNCATEGORIZED_IN, true],
        [UNCATEGORIZED_OUT, false],
    ] as const) {
        meta.set(id, { color: NEUTRAL_COLOR, id, income, name: null, plannable: false });
    }

    const flows: PlanFlow[] = ledger.spending.parts
        .filter((row) => row.day >= lookback)
        .map((row) => ({
            amount: row.amount,
            categoryId: topLevel(row.categoryId, row.income),
            date: new Date(wallNoon(row.day)),
            income: row.income,
        }));

    // From tomorrow: whatever lands today has been logged already, or will be by the sweep.
    const splitParts = partsByEntry(ledger.books.transactionSplits);
    const partsOfSchedule = ({ seed, worth }: Schedule) =>
        allocationsFor({ amount: worth, categoryId: seed.categoryId }, splitParts.get(seed.localId) ?? []);
    const scheduled: PlanFlow[] = schedules.flatMap((schedule) =>
        upcomingCharges(schedule, ledger, yearEnd).flatMap((charge) =>
            partsOfSchedule(schedule).map((part) => ({
                amount: part.amount,
                categoryId: topLevel(part.categoryId, schedule.seed.income),
                date: new Date(wallNoon(charge.day)),
                income: schedule.seed.income,
            }))
        )
    );

    // Rates are keyed by the UTC day of the instant, so the month opens in the ledger's zone, not the browser's.
    const opensOn = (key: MonthKey) => new Date(startOfDay(ledger, opensDay(key)));
    const plans = new Map<string, Map<MonthKey, number | null>>();
    const unpriced: MonthKey[] = [];
    for (const row of ledger.books.budgetPlans) {
        const inYear = row.month >= monthKey(year, 0) && row.month <= monthKey(year, 11);
        if (row.deletedAt !== null || row.amount === null || !inYear || !meta.has(row.categoryId)) {
            continue;
        }
        const opens = opensOn(row.month);
        const amount = limitIn(
            { amount: row.amount, amountUsd: null, currency: row.currency },
            opens,
            ledger.currency,
            ledger.rates
        );
        if (amount === null) {
            unpriced.push(row.month);
        }
        const months = plans.get(row.categoryId) ?? new Map<MonthKey, number | null>();
        months.set(row.month, amount);
        plans.set(row.categoryId, months);
    }

    const budgets = new Map<string, number>();
    const unpricedLimits: string[] = [];
    const opens = opensOn(currentKey);
    for (const row of ledger.books.budgets) {
        if (row.deletedAt === null && row.categoryId !== null && meta.has(row.categoryId)) {
            const limit = limitIn(row, opens, ledger.currency, ledger.limitRates);
            if (limit === null) {
                unpricedLimits.push(row.categoryId);
            } else {
                budgets.set(row.categoryId, monthlyLimit(limit, row.type));
            }
        }
    }

    const goals = new Map<string, PlanGoalMeta>();
    const goalInputs: PlanGoal[] = [];
    for (const { id, name, progress, target, targetDay } of savings) {
        if (!progress.pace) {
            continue;
        }
        const { monthsLeft, perMonth } = progress.pace;
        goals.set(id, { id, name, perMonth, target, targetDay });
        goalInputs.push({ id, perMonth, throughKey: shiftMonthKey(currentKey, Math.max(0, monthsLeft - 1)) });
    }

    const input: YearPlanInput = {
        budgets,
        categories: [...meta.values()].map(({ id, income }) => ({ id, income })),
        firstDayOfMonth,
        flows,
        goals: goalInputs,
        now,
        plans,
        scheduled,
        year,
        zone: PLAN_ZONE,
    };
    /** How many amounts the plan of these days leaves out; `key` narrows it to one month's plans. */
    const leftOutIn = (period: { from: string; to: string }, key?: MonthKey) => {
        const shown = key === undefined ? yearMonthKeys(year) : [key];
        const unplanned = (categoryId: string) => shown.some((month) => !plans.get(categoryId)?.has(month));
        // Only a month with neither a plan nor a limit is estimated from past spending and coming charges.
        const estimated = (row: { categoryId: string | null }, income: boolean) => {
            const categoryId = topLevel(row.categoryId, income);
            return unplanned(categoryId) && (income || !budgets.has(categoryId));
        };
        const past = ledger.spending.parts.filter(
            (row) => row.unvalued && row.day >= habitFrom && row.day < habitTo && estimated(row, row.income)
        );
        const coming = schedules.filter(
            (schedule) =>
                schedule.unvalued &&
                partsOfSchedule(schedule).some((part) => estimated(part, schedule.seed.income)) &&
                upcomingCharges(schedule, ledger, period.to).some((charge) => charge.day >= period.from)
        );
        return (
            new Set([...leftOutBetween(ledger, { accounts: [] }, period), ...past.map((row) => row.id)]).size +
            coming.length +
            unpriced.filter((month) => shown.includes(month)).length +
            unpricedLimits.filter((id) => !meta.get(id)?.income && unplanned(id)).length
        );
    };
    return { categories: meta, currentKey, goals, input, leftOutIn, projection: projectYear(input) };
}

export function useYearPlan(year: number): YearPlan {
    const { ledger, overview } = useDashboard();
    const { model } = useRecurringData();
    return yearPlanOf(ledger, model.schedules, goalViews(ledger, accountRows(ledger, overview)), year);
}

export function trimPlan(months: readonly MonthProjection[], categoryId: string, amount: number, through: MonthKey) {
    const changes = new Map<MonthKey, number>();
    let saves = 0;
    let highest = 0;
    for (const month of months) {
        if (month.status === "closed" || month.key > through) {
            continue;
        }
        const entry = month.categories.find((each) => each.categoryId === categoryId);
        if (!entry || entry.actual >= entry.planned) {
            continue;
        }
        highest = Math.max(highest, entry.planned);
        const next = Math.max(amount, entry.actual);
        if (next < entry.planned) {
            changes.set(month.key, next);
            saves += entry.planned - next;
        }
    }
    return { changes, highest, saves };
}

/** The figure a year table's spending category cell shows: logged once closed, otherwise the plan. */
export function yearSpendingCell(month: MonthProjection, entry: CategoryMonth | undefined): number | null {
    if (!entry) {
        return null;
    }
    return month.status === "closed" ? entry.actual : entry.planned;
}

/** The figure a group child shows so it sums to its summary row: logged closed, projected now, plan ahead. */
export function yearGroupCell(month: MonthProjection, entry: CategoryMonth | undefined): number | null {
    if (!entry) {
        return null;
    }
    return month.status === "closed" ? entry.actual : entry.projected;
}

/**
 * The running month's overspend past its category plans. Adding it to the planned category cells reaches the
 * Spending row, which sums each category's projected figure.
 */
export function monthOverPlan(month: MonthProjection): number {
    if (month.status !== "current") {
        return 0;
    }
    const over = month.out - month.outPlanned;
    return Math.max(0, over);
}

/** The snap a dragged or suggested amount lands on, coarser as the axis grows. */
export function planStep(axisTop: number): number {
    if (axisTop <= 500) {
        return 5;
    }
    if (axisTop <= 2500) {
        return 10;
    }
    return axisTop <= 10_000 ? 50 : 100;
}
