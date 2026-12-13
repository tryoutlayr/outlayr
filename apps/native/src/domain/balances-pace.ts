import { amountToward } from "@outlayr/money/budget-spent";
import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { closedWindowsBefore, typicalOf } from "@outlayr/money/budget-typical";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { median } from "@outlayr/money/stats";

/**
 * Same rollup as `unlimitedSpend`, so a row's bar and its typical meet on one key: a subcategory's
 * spend shows under its parent, and the uncategorized key (null) is never typical.
 */
const rollupKey = (row: ExpenseContribution): string | null => row.parentId ?? row.categoryId;

/** The typical month each category spent, from the up-to-6 closed windows before `month`. */
export function typicalByCategory(
    contributions: readonly ExpenseContribution[],
    month: BudgetWindow,
    type: number,
    since?: Date | null,
    limitedIds: ReadonlySet<string> = new Set()
): Map<string | null, number> {
    const history = new Map<string, number[]>();

    for (const window of closedWindowsBefore({ current: month, since, type })) {
        const startMs = window.start.getTime();
        const endMs = window.end.getTime();
        const sums = new Map<string, number>();
        for (const row of contributions) {
            const at = row.date.getTime();
            if (at < startMs || at >= endMs) {
                continue;
            }
            const key = rollupKey(row);
            // The same coverage rule as `unlimitedSpend`: a limited child does not roll into its parent's typical.
            const covered =
                (row.categoryId !== null && limitedIds.has(row.categoryId)) || (key !== null && limitedIds.has(key));
            if (key === null || covered) {
                continue;
            }
            sums.set(key, (sums.get(key) ?? 0) + row.amount);
        }
        for (const [key, sum] of sums) {
            const series = history.get(key);
            if (series) {
                series.push(sum);
            } else {
                history.set(key, [sum]);
            }
        }
    }

    const typicals = new Map<string | null, number>();
    for (const [key, series] of history) {
        const typical = typicalOf(series);
        if (typical !== null) {
            typicals.set(key, typical);
        }
    }
    return typicals;
}

export interface MonthPace {
    /** Everything spent in the displayed month up to now. */
    spent: number;
    typical: number;
    /** `spent` plus the rest of a typical month, so far as the month's own slice says. */
    projected: number;
    /** `projected − typical`; positive reads over a normal month. */
    delta: number;
}

/**
 * This month against the person's own months. Windows are not all the same length, so each closed
 * window's elapsed slice is scaled by its length: a 9-day slice of a 31-day month is 8.7 days of June.
 */
export function monthPace({
    contributions,
    month,
    now,
    since,
    type,
}: {
    contributions: readonly ExpenseContribution[];
    month: BudgetWindow;
    now: Date;
    since?: Date | null;
    type: number;
}): MonthPace | null {
    const startMs = month.start.getTime();
    const endMs = month.end.getTime();
    const monthLength = endMs - startMs;
    if (monthLength <= 0) {
        return null;
    }

    const cutoffMs = Math.min(now.getTime(), endMs);
    // A live month reads today's spending too; a closed one stops at its own end, which stays exclusive.
    const includeCutoff = now.getTime() < endMs;
    const elapsedMs = Math.max(0, cutoffMs - startMs);
    let spent = 0;
    for (const row of contributions) {
        const at = row.date.getTime();
        if (at < startMs || at > cutoffMs || (!includeCutoff && at === cutoffMs)) {
            continue;
        }
        spent += amountToward(row, null);
    }

    const totals: number[] = [];
    const toDates: number[] = [];
    for (const window of closedWindowsBefore({ current: month, since, type })) {
        const windowStart = window.start.getTime();
        const windowEnd = window.end.getTime();
        const windowCutoff = windowStart + (elapsedMs * (windowEnd - windowStart)) / monthLength;
        let total = 0;
        let toDate = 0;
        for (const row of contributions) {
            const at = row.date.getTime();
            if (at < windowStart || at >= windowEnd) {
                continue;
            }
            const amount = amountToward(row, null);
            total += amount;
            if (at < windowCutoff) {
                toDate += amount;
            }
        }
        // A month with nothing spent says nothing about pace, and a single one is not a pattern.
        if (total > 0) {
            totals.push(total);
            toDates.push(toDate);
        }
    }
    if (totals.length < 2) {
        return null;
    }

    const typical = median(totals);
    const typicalToDate = median(toDates);
    if (typical === null || typicalToDate === null) {
        return null;
    }
    const projected = spent + Math.max(0, typical - typicalToDate);
    return { delta: projected - typical, projected, spent, typical };
}
