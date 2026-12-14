import { partsOf, round, rowsOf } from "../../../lib/dashboard-series-ledger";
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
