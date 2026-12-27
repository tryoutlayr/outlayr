import { partsBetween, round, total } from "../../../lib/dashboard-series-ledger";
import type { Ledger, Scope } from "../../../lib/dashboard-series-ledger";
import { periodOf, shiftPeriodKey } from "../../../lib/dashboard-series-period";
import type { Period } from "../../../lib/dashboard-series-period";
import { addDays, daysBetween } from "../../../lib/ledger";

const PRIOR_PERIODS = 6;
export const MIN_PRIOR_PERIODS = 3;

export interface Usual {
    byCategory: ReadonlyMap<string, number>;
    total: number;
}

const earlier = (a: string, b: string) => (a < b ? a : b);

/** The periods a usual is averaged over, each cut to as far as `period` has run. */
export function priorWindows(ledger: Ledger, period: Period) {
    const elapsed = Math.max(daysBetween(period.from, ledger.today) + 1, 1);
    const closed = elapsed >= period.days;
    const firstSpend = ledger.spending.rows.reduce(
        (first, row) => (row.income ? first : earlier(first, row.day)),
        ledger.today
    );
    return Array.from({ length: PRIOR_PERIODS }, (_, index) =>
        periodOf(shiftPeriodKey(period.key, -(index + 1)), ledger.firstDayOfMonth)
    )
        .filter((prior) => prior.from >= firstSpend)
        .map((prior) => ({ cut: closed ? prior.to : earlier(addDays(prior.from, elapsed - 1), prior.to), prior }));
}

export function usualSpend(ledger: Ledger, period: Period, scope: Scope): Usual | null {
    const windows = priorWindows(ledger, period);
    if (windows.length < MIN_PRIOR_PERIODS) {
        return null;
    }
    const sums = new Map<string, number>();
    for (const { cut, prior } of windows) {
        const spend = (to: string) =>
            Map.groupBy(partsBetween(ledger, scope, prior.from, to, false), (row) => row.topId);
        for (const [id, rows] of spend(cut)) {
            sums.set(id, (sums.get(id) ?? 0) + total(ledger, rows));
        }
    }
    const byCategory = new Map([...sums].map(([id, sum]) => [id, round(ledger, sum / windows.length)]));
    return {
        byCategory,
        total: round(
            ledger,
            [...byCategory.values()].reduce((sum, each) => sum + each, 0)
        ),
    };
}
