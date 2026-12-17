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
