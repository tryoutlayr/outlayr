import { countedLedger, readStart } from "@outlayr/money/installments-by-month";
import { isPayoffPlan } from "@outlayr/money/savings-goal";
import { valuedByPart } from "@outlayr/money/split";
import { limitIn, limitQuotes } from "@outlayr/money/valuation";
import {
    LOOKBACK_MONTHS,
    monthKey,
    monthKeyAt,
    monthKeyWindow,
    monthlyLimit,
    projectYear,
    shiftMonthKey,
    UNCATEGORIZED_IN,
    UNCATEGORIZED_OUT,
} from "@outlayr/money/year-plan";
import type { MonthKey, PlanFlow, YearPlanInput, YearProjection } from "@outlayr/money/year-plan";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, gte, isNotNull, isNull, lte } from "drizzle-orm";

import { useSetting } from "@/contexts/display-settings-context";
import { useLedgerZone } from "@/data/ledger-zone";
import type { Database } from "@/db/client";
import { budgetPlans, budgets, categories, transactions } from "@/db/schema";
import { occurrencesBetween } from "@/domain/upcoming";

import { budgetPlansQuery } from "./budget-plans-core";
import { kept } from "./deletion-plan";
import { useSchedules } from "./installment-schedules";
import { useLiveQuery } from "./live-query";
import { useUpcomingTransactions } from "./log-filtered";
import { useSavingsGoals } from "./savings-goals";
import { useParts } from "./splits";
import { usePendingDeletes } from "./use-deferred-delete";
import { useValuation, useValuationIn } from "./use-valuation";

export interface PlanCategoryMeta {
    color: string | null;
    emoji: string | null;
    icon: string | null;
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
    targetDate: Date;
}

export interface YearPlan {
    categories: ReadonlyMap<string, PlanCategoryMeta>;
    currency: string;
    /** False when a logged or scheduled row, or a skipped plan or budget limit, had no value. */
    exact: boolean;
    goals: ReadonlyMap<string, PlanGoalMeta>;
    input: YearPlanInput;
    projection: YearProjection;
}

/**
 * Everything the projection reads for `year`, valued into the ledger's currency. Logged entries reach six months
 * behind the running month so each category has a typical month to fall back on.
 */
export function useYearPlan(db: Database, nowMs: number, year: number): YearPlan {
    const firstDayOfMonth = useSetting("firstDayOfMonth");
    const { displayCurrency, rates } = useValuation(db);
    const zone = useLedgerZone(db);
    const { addDays, startOfDay } = zonedCalendar(zone);
    const now = new Date(nowMs);
    const currentKey = monthKeyAt(now, firstDayOfMonth, zone);
    const lookback = Math.min(
        monthKeyWindow(shiftMonthKey(currentKey, -LOOKBACK_MONTHS), firstDayOfMonth, zone).start.getTime(),
        monthKeyWindow(monthKey(year, 0), firstDayOfMonth, zone).start.getTime()
    );
    const yearEnd = monthKeyWindow(monthKey(year, 11), firstDayOfMonth, zone).end;

    const categoryRows = useLiveQuery(categories, () =>
        db.select().from(categories).where(isNull(categories.deletedAt))
    );
    const pending = usePendingDeletes();
    const purchases = useSchedules(db);
    const loggedSince = new Date(lookback);
    const from = readStart(loggedSince, purchases);
    const logged = useLiveQuery(
        transactions,
        () =>
            db
                .select({
                    amount: transactions.amount,
                    amountUsd: transactions.amountUsd,
                    categoryId: transactions.categoryId,
                    currency: transactions.currency,
                    date: transactions.date,
                    exchangeRate: transactions.exchangeRate,
                    exchangeRateType: transactions.exchangeRateType,
                    id: transactions.id,
                    income: transactions.income,
                })
                .from(transactions)
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        gte(transactions.date, from),
                        lte(transactions.date, now),
                        kept("transactions", pending)
                    )
                ),
        [from.getTime(), nowMs, pending],
        nowMs
    );
    const planRows = useLiveQuery(budgetPlans, () => budgetPlansQuery(db, monthKey(year, 0), monthKey(year, 11)), [
        year,
    ]);
    const budgetRows = useLiveQuery(budgets, () =>
        db
            .select({
                amount: budgets.amount,
                amountUsd: budgets.amountUsd,
                categoryId: budgets.categoryId,
                currency: budgets.currency,
                type: budgets.type,
            })
            .from(budgets)
            .where(and(isNull(budgets.deletedAt), isNotNull(budgets.categoryId)))
    );
    // A plan stores no USD value, so one set before the main currency changed needs its own rate.
    const { rates: planRates } = useValuationIn(
        db,
        displayCurrency,
        limitQuotes(planRows.map(({ currency }) => ({ amountUsd: null, currency })))
    );
    const { rates: limitRates } = useValuationIn(db, displayCurrency, limitQuotes(budgetRows));
    const { schedules } = useUpcomingTransactions(db, nowMs, false);
    const savings = useSavingsGoals(db, nowMs);

    const parents = new Map(categoryRows.map((row) => [row.id, row.parentId]));
    const parts = useParts(db, parents);
    const topLevel = (categoryId: string | null, income: boolean): string => {
        if (categoryId === null || !parents.has(categoryId)) {
            return income ? UNCATEGORIZED_IN : UNCATEGORIZED_OUT;
        }
        const parentId = parents.get(categoryId) ?? null;
        return parentId !== null && parents.has(parentId) ? parentId : categoryId;
    };

    const meta = new Map<string, PlanCategoryMeta>();
    for (const row of categoryRows) {
        if (row.parentId === null || !parents.has(row.parentId)) {
            meta.set(row.id, {
                color: row.color,
                emoji: row.emoji,
                icon: row.icon,
                id: row.id,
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
        meta.set(id, { color: null, emoji: null, icon: null, id, income, name: null, plannable: false });
    }

    // An installment not due yet is in neither: `scheduled` holds only what will be logged as an entry.
    const { byCategory: expandedLogged } = countedLedger(
        logged,
        { now, since: loggedSince },
        { parts, schedules: purchases },
        displayCurrency,
        rates
    );
    let exact = !expandedLogged.some((row) => row.unvalued);
    const flows: PlanFlow[] = expandedLogged.map((row) => ({
        amount: row.amount,
        categoryId: topLevel(row.categoryId, row.income),
        date: row.date,
        income: row.income,
    }));

    // From tomorrow: whatever lands today has been logged already, or will be by the sweep.
    const upcoming = occurrencesBetween(schedules, now, addDays(startOfDay(now), 1), yearEnd, zone);
    const expandedUpcoming = valuedByPart(upcoming, parts, displayCurrency, rates);
    if (expandedUpcoming.some((row) => row.unvalued)) {
        exact = false;
    }
    const scheduled: PlanFlow[] = expandedUpcoming.map((row) => ({
        amount: row.amount,
        categoryId: topLevel(row.categoryId, row.income),
        date: row.date,
        income: row.income,
    }));

    const plans = new Map<string, Map<MonthKey, number | null>>();
    for (const row of planRows) {
        if (row.amount === null || !meta.has(row.categoryId)) {
            continue;
        }
        const opens = monthKeyWindow(row.month, firstDayOfMonth, zone).start;
        const amount = limitIn(
            { amount: row.amount, amountUsd: null, currency: row.currency },
            opens,
            displayCurrency,
            planRates
        );
        if (amount === null) {
            exact = false;
        }
        let months = plans.get(row.categoryId);
        if (!months) {
            months = new Map();
            plans.set(row.categoryId, months);
        }
        months.set(row.month, amount);
    }

    const budgetsByCategory = new Map<string, number>();
    const opens = monthKeyWindow(currentKey, firstDayOfMonth, zone).start;
    for (const row of budgetRows) {
        if (row.categoryId !== null && meta.has(row.categoryId)) {
            const limit = limitIn(row, opens, displayCurrency, limitRates);
            if (limit === null) {
                exact = false;
            } else {
                budgetsByCategory.set(row.categoryId, monthlyLimit(limit, row.type));
            }
        }
    }

    const goals = new Map<string, PlanGoalMeta>();
    const goalInputs: YearPlanInput["goals"][number][] = [];
    for (const { goal, progress, target } of savings) {
        if (isPayoffPlan(goal) || !progress.pace) {
            continue;
        }
        const { monthsLeft, perMonth } = progress.pace;
        goals.set(goal.id, { id: goal.id, name: goal.name, perMonth, target, targetDate: goal.targetDate });
        goalInputs.push({ id: goal.id, perMonth, throughKey: shiftMonthKey(currentKey, Math.max(0, monthsLeft - 1)) });
    }

    const input: YearPlanInput = {
        budgets: budgetsByCategory,
        categories: [...meta.values()].map(({ id, income }) => ({ id, income })),
        firstDayOfMonth,
        flows,
        goals: goalInputs,
        now,
        plans,
        scheduled,
        year,
        zone,
    };

    return { categories: meta, currency: displayCurrency, exact, goals, input, projection: projectYear(input) };
}
