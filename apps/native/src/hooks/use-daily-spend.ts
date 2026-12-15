import { overallBudgetFigures } from "@outlayr/money/budget-figures";
import type { StoredBudget } from "@outlayr/money/budget-figures";
import { BUDGET_TYPE, startOfPeriod } from "@outlayr/money/budget-window";
import { utcDateString } from "@outlayr/money/dates";

import { useSetting } from "@/contexts/display-settings-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useExpenseContributions } from "@/data/budgets";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { useValuation } from "@/data/use-valuation";
import type { Database } from "@/db/client";
import { dailyAllowance } from "@/domain/daily-allowance";

export interface DailySpend {
    perDay: number;
    periodEnd: Date;
    spentToday: number;
}

/** The month's budget read the way the plan prints it: what one day gets, and what the month already took. */
export function useDailySpend(db: Database, amount: number): DailySpend {
    const currency = useGlobalCurrency(db);
    const nowMs = useNow();
    const firstDayOfMonth = useSetting("firstDayOfMonth");
    const firstWeekday = useSetting("firstWeekday");
    const zone = useLedgerZone(db);
    const now = new Date(nowMs);
    const periodStart = startOfPeriod(now, BUDGET_TYPE.month, { firstDayOfMonth, firstWeekday }, zone);
    const sinceMs = Date.parse(utcDateString(periodStart.getTime()));
    const contributions = useExpenseContributions(db, nowMs, sinceMs);
    const { displayCurrency, rates } = useValuation(db);
    const draft: StoredBudget = {
        amount: Math.abs(amount),
        amountUsd: null,
        currency,
        dateCreated: now,
        rollover: false,
        startDate: periodStart,
        type: BUDGET_TYPE.month,
    };
    const figures = overallBudgetFigures(draft, contributions, { displayCurrency, now, rates, zone });
    return dailyAllowance(contributions, figures, now, firstDayOfMonth);
}
