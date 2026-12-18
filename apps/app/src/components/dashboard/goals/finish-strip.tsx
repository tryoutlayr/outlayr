import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { finishStripModel, scenarioTiming } from "./detail-model";
import type { ScenarioTiming } from "./detail-model";
import { useGoalFlows } from "./flow-context";
import { addMonths, monthOf } from "./model";
import type { GoalView, PacePlan } from "./model";
import { useGoalMoney } from "./parts";
import { SectionHead } from "./shared";

function DeadlineButton({
    className,
    size = "sm",
    view,
}: {
    className?: string;
    size?: "sm" | "default";
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    const label = view.targetDay === null ? copy.finish.setDeadline : copy.finish.moveDeadline;
    return (
        <Button
            className={cn("max-sm:min-h-11", className)}
            onClick={() => open({ goalId: view.id, kind: "deadline" })}
            size={size}
            variant="outline"
        >
            {label}
        </Button>
    );
}

/** The row with the due date or the undated prompt and its deadline action. */
export function DeadlineRow({ className, view }: { className?: string; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const date = useDateFormat();
    let label: ReactNode = copy.finish.noDeadline;
    if (view.targetDay !== null) {
        label = copy.finish.dueDate({ date: date.full(view.targetDay) });
    }
    return (
        <div className={cn("text-app-label flex min-h-12 items-center justify-between gap-3 border-b py-2", className)}>
            <span className="min-w-0 truncate">{label}</span>
            <DeadlineButton className="shrink-0" size="default" view={view} />
        </div>
    );
}

export function FinishStrip({
    mode,
    projection,
    targetDay,
    view,
}: {
    mode: "wide" | "compact";
    projection: string;
    targetDay: string;
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const strip = finishStripModel(ledger.today, targetDay, projection, mode === "compact" ? 8 : 12);
    const compact = mode === "compact";
    return (
        <section className="border-b pt-4 pb-4">
            <SectionHead right={<DeadlineButton view={view} />} title={copy.finish.title} />
            <div className="bg-app-muted relative mx-3 mt-6 mb-2.5 h-0.5">
                {[
                    {
                        position: strip.duePercent,
                        markerClass: "rounded-full bg-app-ink",
                        label: copy.finish.dueDate({ date: date.full(targetDay) }).value,
                    },
                    {
                        position: strip.projectedPercent,
                        markerClass: "rotate-45 bg-app-bg",
                        label: `${copy.chart.legendProjected.value} ${date.full(projection)}`,
                    },
                ].map(({ position, markerClass, label }) => (
                    <Tooltip key={markerClass}>
                        <TooltipTrigger
                            aria-label={label}
                            className="goal-finish-marker focus-visible:outline-app-tint absolute top-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-sm focus-visible:outline-2"
                            style={{ left: `${position}%` }}
                        >
                            <span aria-hidden className={cn("border-app-ink size-[11px] border-2", markerClass)} />
                        </TooltipTrigger>
                        <TooltipContent>{label}</TooltipContent>
                    </Tooltip>
                ))}
            </div>
            <div className="text-app-caption text-muted-foreground mb-3.5 flex justify-between font-mono tabular-nums">
                {strip.months.map((month) => (
                    <span key={month}>{date.monthShort(month)}</span>
                ))}
            </div>
            <div
                className={cn(
                    "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono tabular-nums",
                    compact ? "text-app-caption" : "text-app-label"
                )}
            >
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <i aria-hidden className="bg-app-ink inline-block size-2 shrink-0 rounded-full" />
                    {copy.finish.dueDate({ date: date.full(targetDay) })}
                </span>
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                    {copy.chart.legendProjected}
                    <i aria-hidden className="border-app-ink inline-block size-2 shrink-0 rotate-45 border-2" />
                    {date.full(projection)}
                </span>
            </div>
        </section>
    );
}

export function FinishScenarios({
    hasCompleted,
    mode,
    plan,
    targetDay,
}: {
    hasCompleted: boolean;
    mode: "wide" | "compact";
    plan: PacePlan;
    targetDay: string;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const date = useDateFormat();
    const monthYear = useMonthYear();
    const compact = mode === "compact";
    const rows = plan.scenarios.filter((scenario) => !(scenario.kind === "current" && scenario.finishDay === null));
    const timingText = (timing: ScenarioTiming) => {
        switch (timing.kind) {
            case "late": {
                return copy.finish.late({ count: String(timing.months) });
            }
            case "early": {
                return copy.finish.early({ count: String(timing.months) });
            }
            case "onTime": {
                return copy.finish.onTime;
            }
            default: {
                return "–";
            }
        }
    };
    return (
        <section className="min-w-0 overflow-x-auto">
            <SectionHead title={copy.finish.scenariosTitle} />
            <div className={cn("mt-2 min-w-fit", compact ? "text-app-caption" : "text-app-label")}>
                <div className="text-muted-foreground text-app-caption grid h-8 grid-cols-3 items-center gap-3 px-1.5">
                    <span>{copy.finish.colMonth}</span>
                    <span className="text-right">{copy.finish.colFinish}</span>
                    <span className="text-right">{copy.finish.colTiming}</span>
                </div>
                {rows.map((scenario, index) => {
                    const timing = scenarioTiming(targetDay, scenario.finishDay);
                    const markNeeded = scenario.kind === "needed" && hasCompleted;
                    const numeric = timing.kind === "late" || timing.kind === "early";
                    return (
                        <div
                            className={cn(
                                "grid grid-cols-3 items-center gap-3 border-t px-1.5",
                                compact ? "h-8" : "h-[39px]",
                                markNeeded && "bg-app-fill font-medium"
                            )}
                            key={`${scenario.kind}-${index}`}
                        >
                            <span className="dash-figure whitespace-nowrap">
                                {format(scenario.amount, ledger.currency)}
                            </span>
                            <span className="dash-figure text-right whitespace-nowrap">
                                {scenario.finishDay === null ? copy.panel.noDate : monthYear(scenario.finishDay)}
                            </span>
                            <span className={cn("text-right whitespace-nowrap", numeric && "dash-figure")}>
                                {timingText(timing)}
                            </span>
                        </div>
                    );
                })}
            </div>
            {plan.extra > 0 ? (
                <div
                    className={cn(
                        "text-app-label flex min-h-9 items-center justify-between gap-3 border-y py-2",
                        compact && "text-app-caption"
                    )}
                >
                    <span className="text-muted-foreground">
                        {copy.finish.extraToFinish({ month: date.month(monthOf(targetDay)) })}
                    </span>
                    <span className="dash-figure font-medium whitespace-nowrap">
                        {copy.finish.perMonth({
                            amount: format(plan.extra, ledger.currency, "always"),
                        })}
                    </span>
                </div>
            ) : null}
            {hasCompleted ? null : (
                <p className="text-muted-foreground text-app-label mt-3.5">
                    {copy.finish.forecastAfter({
                        month: date.month(addMonths(monthOf(ledger.today), 1)),
                    })}
                </p>
            )}
        </section>
    );
}
