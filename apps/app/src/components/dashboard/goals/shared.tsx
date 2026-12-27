import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

import { accountRows } from "../accounts/model";
import { useGoalFlows } from "./flow-context";
import { contributions, goalChart, monthlyAdded, pacePlan, projectedFinish, standingOf } from "./model";
import type { Contribution, GoalChart, GoalView, MonthAdded, PacePlan, Projection, Standing } from "./model";
import { clamp, useGoalMoney } from "./parts";

/** Kept in its own hook so the compiler caches the rows apart from whatever the screen derives next. */
export function useAccountRows() {
    const { ledger, overview } = useDashboard();
    return accountRows(ledger, overview);
}

export interface GoalDetailData {
    added: MonthAdded[];
    chart: GoalChart | null;
    hasCompleted: boolean;
    plan: PacePlan | null;
    projection: Projection | null;
    rows: Contribution[];
}

/** The figures a goal page and its docked panel both read. */
export function useGoalDetail(view: GoalView | null): GoalDetailData | null {
    const { ledger } = useDashboard();
    if (view === null) {
        return null;
    }
    const added = monthlyAdded(ledger, view);
    const projection = projectedFinish(ledger, view);
    const chart = view.comparable ? goalChart(ledger, view, projection?.day ?? null) : null;
    return {
        added,
        chart,
        hasCompleted: added.some((month) => !month.current && !month.opening),
        plan: pacePlan(ledger, view),
        projection,
        rows: contributions(ledger, view),
    };
}

export function missingRateMessage(view: GoalView, copy: ReturnType<typeof useIntlayer<"dashboard-goals">>) {
    const account = view.account.name;
    return view.missingCurrency === null
        ? copy.totals.needsRate({ account }).value
        : copy.totals.needsCurrencyRate({ account, currency: view.missingCurrency }).value;
}

export function SectionHead({ className, right, title }: { className?: string; right?: ReactNode; title: ReactNode }) {
    return (
        <div className={cn("flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1", className)}>
            <h3 className="text-app-compact min-w-0 font-semibold tracking-[-0.01em]">{title}</h3>
            {right === undefined || right === null ? null : <span className="shrink-0">{right}</span>}
        </div>
    );
}

export function StandingLabel({
    className,
    reached = false,
    standing,
    undated,
}: {
    className?: string;
    reached?: boolean;
    undated?: ReactNode;
    standing: Standing | null | undefined;
}) {
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const { ledger } = useDashboard();
    const base = "text-app-label whitespace-nowrap font-medium";
    if (reached) {
        return (
            <span className={cn(base, "inline-flex items-center gap-1", className)}>
                <Glyph icon={Tick02Icon} size={13} />
                {copy.pace.reached}
            </span>
        );
    }
    if (standing === undefined) {
        return null;
    }
    if (standing === null) {
        return <span className={cn(base, "text-muted-foreground", className)}>{undated ?? copy.detail.undated}</span>;
    }
    switch (standing.kind) {
        case "ahead": {
            return (
                <span className={cn(base, className)}>
                    {copy.pace.ahead({ amount: format(standing.amount, ledger.currency) })}
                </span>
            );
        }
        case "behind": {
            return (
                <span className={cn(base, "text-app-warn", className)}>
                    {copy.pace.behind({ amount: format(standing.amount, ledger.currency) })}
                </span>
            );
        }
        case "onPace": {
            return <span className={cn(base, className)}>{copy.pace.onPace}</span>;
        }
        default: {
            return <span className={cn(base, "text-app-warn", className)}>{copy.pace.noRate}</span>;
        }
    }
}

export function GoalStandingText({ className, view }: { className?: string; view: GoalView }) {
    return <StandingLabel className={className} reached={view.progress.reached} standing={standingOf(view)} />;
}

export function GoalMeter({
    className,
    even = null,
    mode = "pace",
    value,
}: {
    className?: string;
    even?: number | null;
    mode?: "pace" | "plain" | "reached";
    value: number;
}) {
    const copy = useIntlayer("dashboard-goals");
    const width = mode === "reached" ? 100 : clamp(value) * 100;
    return (
        <div className={cn("relative py-1.5", className)}>
            <Progress
                aria-label={copy.chart.progress.value}
                className="[&_[data-slot=progress-indicator]]:bg-app-ink block w-full gap-0 [&_[data-slot=progress-indicator]]:[animation:app-wipe-in_var(--duration-app-dissolve)_var(--ease-app-dissolve)_both] [&_[data-slot=progress-indicator]]:rounded-full [&>[data-slot=progress-track]]:h-1.5 [&>[data-slot=progress-track]]:rounded-full [&>[data-slot=progress-track]]:bg-[color-mix(in_srgb,var(--color-app-ink)_18%,transparent)]"
                value={width}
            />
            {mode === "pace" && even !== null ? (
                <ChartSpan
                    aria-hidden
                    className="bg-app-ink absolute top-1/2 h-3.5 w-px -translate-x-1/2 -translate-y-1/2"
                    dimension="left"
                    value={clamp(even) * 100}
                />
            ) : null}
        </div>
    );
}

export function GoalSummary({
    children,
    savedLabel,
    view,
}: {
    children?: ReactNode;
    savedLabel?: string;
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const { open } = useGoalFlows();
    const { reached } = view.progress;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    let mode: "pace" | "plain" | "reached" = "pace";
    if (reached) {
        mode = "reached";
    } else if (view.targetDay === null) {
        mode = "plain";
    }
    return (
        <div className="app-goals min-w-0">
            <div className="text-app-label flex min-h-6 items-center justify-between gap-3">
                <span className="text-muted-foreground min-w-0 truncate">{view.account.name}</span>
                <GoalStandingText className="shrink-0" view={view} />
            </div>
            {savedLabel ? <div className="text-app-caption text-muted-foreground mt-2">{savedLabel}</div> : null}
            <div className="mt-1 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="dash-figure text-app-figure font-medium">
                    <RollingMoney currency={view.savedCurrency} value={view.saved} />
                </span>
                <span className="dash-figure text-app-label font-medium">
                    {copy.detail.ofTarget({ amount: format(view.target, view.targetCurrency) })}
                </span>
            </div>
            {view.comparable ? (
                <GoalMeter className="mt-1.5" even={even} mode={mode} value={view.progress.fraction} />
            ) : null}
            <div className="mt-3.5 flex items-center gap-2.5 max-sm:[&>button]:min-h-11">
                <Button className="flex-1" onClick={() => open({ goalId: view.id, kind: "edit" })} variant="outline">
                    {copy.menu.edit}
                </Button>
                {reached ? null : (
                    <Button className="flex-1" variant="default" onClick={() => open({ goalId: view.id, kind: "add" })}>
                        <Glyph icon={Add01Icon} size={16} />
                        {copy.menu.addMoney}
                    </Button>
                )}
            </div>
            {children}
        </div>
    );
}

export function PairRow({ children, className, label }: { children: ReactNode; className?: string; label: ReactNode }) {
    return (
        <div
            className={cn("text-app-label flex min-h-10 items-center justify-between gap-3 border-b py-2.5", className)}
        >
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 font-medium whitespace-nowrap">{children}</span>
        </div>
    );
}
