import type { CSSProperties } from "react";

import type { DashboardSearch } from "@/components/dashboard/shell/filters";

export const FIGURE = "dash-figure";

/** A style that also carries the stagger index the motion classes read. */
export const stepStyle = (index: number, style: CSSProperties = {}): CSSProperties & { "--i": number } => ({
    "--i": index,
    ...style,
});

type Onward =
    | "/accounts/net-worth"
    | "/insights"
    | "/insights/breakdown"
    | "/insights/cash-flow"
    | "/insights/recap"
    | "/insights/reports"
    | "/insights/year"
    | "/transactions";

/** The search a link out of a card carries: the accounts always, the span only between Insights tabs. */
export const onwardSearch =
    (to: Onward, category?: string) =>
    (prev: DashboardSearch): DashboardSearch => ({
        accounts: prev.accounts,
        category,
        period: to.startsWith("/insights") ? prev.period : undefined,
    });

const STEPS = [1, 2, 2.5, 5, 10];

export function niceScale(minValue: number, maxValue: number, minimumStep = 0) {
    const min = Math.min(0, minValue);
    const max = Math.max(0, maxValue);
    if (max === min) {
        return { high: 1, low: 0, ticks: [0, 1] };
    }
    const rough = (max - min) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = Math.max(minimumStep, (STEPS.find((each) => each * magnitude >= rough) ?? 10) * magnitude);
    const low = Math.floor(min / step) * step;
    const high = Math.ceil(max / step) * step;
    const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) =>
        Number((low + index * step).toFixed(10))
    );
    return { high, low, ticks };
}
