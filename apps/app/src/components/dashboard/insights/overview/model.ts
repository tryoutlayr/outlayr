import { partsBetween, total } from "@/lib/dashboard-series-ledger";
import type { Ledger, Scope } from "@/lib/dashboard-series-ledger";
import { periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";

export interface SpanSpend {
    key: string;
    spent: number;
}

/** What one category took in each of the last `count` spans, the open one last. */
export function categoryHistory(ledger: Ledger, span: Period, scope: Scope, categoryId: string, count: number) {
    return Array.from({ length: count }, (_, index): SpanSpend => {
        const each = periodOf(shiftPeriodKey(span.key, index + 1 - count), ledger.firstDayOfMonth);
        const to = each.to < ledger.today ? each.to : ledger.today;
        return {
            key: each.key,
            spent: total(
                ledger,
                partsBetween(ledger, scope, each.from, to, false).filter(
                    (row) => row.topId === categoryId || row.categoryId === categoryId
                )
            ),
        };
    });
}

const AXIS_ROWS = 4;
const STEPS = [1, 2, 2.5, 5, 10];
const HEADROOM = 1.1;

/**
 * A y-axis ruled on round figures. `top` ends on a rule; `roomy` adds headroom in half
 * steps, so a tag above the highest point stays inside the plot.
 */
export function axisOf(max: number) {
    if (max <= 0) {
        return { roomy: AXIS_ROWS, rows: AXIS_ROWS, step: 1, top: AXIS_ROWS };
    }
    const rough = max / AXIS_ROWS;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = (STEPS.find((each) => each * magnitude >= rough) ?? 10) * magnitude;
    const rows = Math.max(Math.ceil(max / step), 1);
    const half = step / 2;
    return { roomy: Math.ceil((max * HEADROOM) / half) * half, rows, step, top: rows * step };
}
