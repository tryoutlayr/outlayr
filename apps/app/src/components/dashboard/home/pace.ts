import { decimalsFor } from "@outlayr/money/currency";

import { partsBetween, partsOf, round, rowsOf, total } from "../../../lib/dashboard-series-ledger";
import type { Ledger, Scope } from "../../../lib/dashboard-series-ledger";
import { priorSlice } from "../../../lib/dashboard-series-period";
import type { Period } from "../../../lib/dashboard-series-period";
import { addDays, daysBetween } from "../../../lib/ledger";

const MAX_POINTS = 366;

export function spendingPace(ledger: Ledger, period: Period, scope: Scope, categories: readonly string[]) {
    const through = ledger.today < period.to ? ledger.today : period.to;
    const prior = priorSlice(period, ledger.today, ledger.firstDayOfMonth);
    const picked = new Set(categories);
    const rows = picked.size ? partsOf(ledger, scope, false) : rowsOf(ledger, scope, false);
    const elapsed = Math.max(0, daysBetween(period.from, through) + 1);
    const count = Math.min(MAX_POINTS, elapsed);

    // Keep every day up to a year. On longer ranges, bucket before drawing, retaining both endpoints.
    const offset = (index: number) => Math.floor((index * (elapsed - 1)) / Math.max(1, count - 1));
    const points = Array.from({ length: count }, (_, index) => {
        const dayIndex = offset(index);
        const previous = addDays(prior.from, dayIndex);
        return {
            day: addDays(period.from, dayIndex),
            number: dayIndex + 1,
            // Closed periods compare their full totals, even across February's shorter boundary.
            priorDay: previous > prior.to || index === count - 1 ? prior.to : previous,
            previous: 0,
            spent: 0,
        };
    });

    for (const row of rows) {
        if (row.day < prior.from || row.day > through || (picked.size && !picked.has(row.topId))) {
            continue;
        }
        const current = row.day >= period.from;
        if (!current && row.day > prior.to) {
            continue;
        }
        const day = daysBetween(current ? period.from : prior.from, row.day);
        const index = Math.min(count - 1, Math.ceil((day * (count - 1)) / Math.max(1, elapsed - 1)));
        const point = points[index];
        if (point) {
            point[current ? "spent" : "previous"] += row.amount;
        }
    }
    let spent = 0;
    let previous = 0;
    for (const point of points) {
        spent += point.spent;
        previous += point.previous;
        point.spent = round(ledger, spent);
        point.previous = round(ledger, previous);
    }
    return points;
}

export type PacePoint = ReturnType<typeof spendingPace>[number];

export interface PaceCallout {
    /** The biggest category's amount on that day. */
    amount: number;
    day: string;
    topId: string;
    /** All spending on that day, which decides whether the day earns a callout. */
    total: number;
}

const CALLOUT_PERCENT = 15;
const HUNDRED = 100;
const MAX_CALLOUTS = 2;

/**
 * Days whose spending is at least 15% of the period, ranked by total,
 * labelled with that day's top category.
 */
export function paceCallouts(
    ledger: Ledger,
    period: Period,
    scope: Scope,
    categories: readonly string[]
): PaceCallout[] {
    const through = ledger.today < period.to ? ledger.today : period.to;
    if (period.from > through) {
        return [];
    }
    const picked = new Set(categories);
    const rows = partsBetween(ledger, scope, period.from, through, false).filter(
        (row) => picked.size === 0 || picked.has(row.topId)
    );
    const scale = 10 ** decimalsFor(ledger.currency);
    const periodSpent = Math.round(total(ledger, rows) * scale);
    if (periodSpent <= 0) {
        return [];
    }
    const byDay = Map.groupBy(rows, (row) => row.day);
    const days: PaceCallout[] = [];
    for (const [day, dayRows] of byDay) {
        const dayTotal = total(ledger, dayRows);
        if (Math.round(dayTotal * scale) * HUNDRED < periodSpent * CALLOUT_PERCENT) {
            continue;
        }
        let amount = 0;
        let topId = "";
        for (const [id, categoryRows] of Map.groupBy(dayRows, (row) => row.topId)) {
            const value = total(ledger, categoryRows);
            if (value > amount || (value === amount && (topId === "" || id < topId))) {
                amount = value;
                topId = id;
            }
        }
        if (topId !== "") {
            days.push({ amount, day, topId, total: dayTotal });
        }
    }
    return days
        .toSorted((a, b) => b.total - a.total || a.day.localeCompare(b.day))
        .slice(0, MAX_CALLOUTS)
        .toSorted((a, b) => a.day.localeCompare(b.day));
}
