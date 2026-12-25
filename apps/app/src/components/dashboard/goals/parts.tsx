import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { useNavigate } from "@tanstack/react-router";
import { useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNumberLocale } from "@/lib/exchange-locale";
import { money } from "@/lib/ledger";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useGoalFlows } from "./flow-context";
import type { GoalView, Standing } from "./model";

export const PERCENT = 100;

export function useGoalMoney() {
    const { showCents } = useContext(LedgerSettingsContext);
    const numberLocale = useNumberLocale();
    return (amount: number, currency: string, sign?: "always" | "auto") =>
        money(amount, currency, sign, showCents, numberLocale);
}

export const clamp = (value: number) => Math.min(1, Math.max(0, value));

const TRACK = "relative block h-1.5 w-full rounded-app-xs bg-[color-mix(in_srgb,var(--color-app-ink)_18%,transparent)]";
const FILL = "app-chart-in bg-app-ink block h-full rounded-full";
const TICK = "bg-app-ink block h-3.5 w-0.5 rounded-xs shadow-[0_0_0_1px_var(--color-app-bg)]";
const TICK_BUTTON =
    "focus-visible:outline-app-tint absolute top-1/2 z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-default items-center justify-center rounded-app-xs outline-none focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * Savings progress in ink only: the track is fixed, the fill wipes in once, and the pace tick sits over it.
 * The accent is reserved for primary actions, selection and focus.
 */
export function GoalBar({
    className = "",
    currency,
    even,
    expected,
    reached = false,
    value,
}: {
    className?: string;
    currency?: string;
    /** Where an even pace should stand today, drawn as a tick. */
    even?: number | null;
    /** The balance the pace line expects today, shown on the tick's hover or focus. */
    expected?: number;
    reached?: boolean;
    value: number;
}) {
    const { pace } = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const share = clamp(value);
    const tickShare = clamp(even ?? 0);
    const showTick = !reached && even !== null && even !== undefined;
    let tick: ReactNode = null;
    if (showTick) {
        const visual = <span aria-hidden className={TICK} />;
        if (expected !== undefined && currency !== undefined) {
            const label = pace.expected({ amount: format(expected, currency) }).value;
            tick = (
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <button
                                aria-label={label}
                                className={TICK_BUTTON}
                                style={{ left: `${tickShare * PERCENT}%` }}
                                type="button"
                            >
                                {visual}
                            </button>
                        }
                    />
                    <TooltipContent className="rounded-app-sm px-[11px] py-1.5" side="top" sideOffset={6}>
                        {label}
                    </TooltipContent>
                </Tooltip>
            );
        } else {
            tick = (
                <span
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                    style={{ left: `${tickShare * PERCENT}%` }}
                >
                    {visual}
                </span>
            );
        }
    }
    return (
        <span className={cn("relative block", className)}>
            <span className={TRACK}>
                <span className={FILL} style={{ width: `${(reached ? 1 : share) * PERCENT}%` }} />
                {tick}
            </span>
        </span>
    );
}

export function StandingBadge({
    standing,
    undated = false,
}: {
    standing: Standing | null;
    /** Draw "Undated" when the goal has no target date, instead of nothing. */
    undated?: boolean;
}) {
    const { pace } = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const { currency } = useDashboard().ledger;
    if (standing === null) {
        if (!undated) {
            return null;
        }
        return (
            <span className="text-muted-foreground text-app-label font-medium whitespace-nowrap">{pace.undated}</span>
        );
    }
    let tone = "text-app-ink";
    let label: ReactNode;
    switch (standing.kind) {
        case "ahead": {
            label = pace.ahead({ amount: format(standing.amount, currency) });
            break;
        }
        case "behind": {
            tone = "text-app-warn";
            label = pace.behind({ amount: format(standing.amount, currency) });
            break;
        }
        case "onPace": {
            label = pace.onPace;
            break;
        }
        default: {
            tone = "text-app-warn";
            label = pace.noRate;
        }
    }
    return <span className={cn("text-app-label font-medium whitespace-nowrap", tone)}>{label}</span>;
}

export function ReachedBadge({ children }: { children?: ReactNode }) {
    const { pace } = useIntlayer("dashboard-goals");
    return (
        <span className="app-goal-badge-in text-app-ink text-app-label inline-flex items-center gap-1 font-medium whitespace-nowrap">
            <span aria-hidden className="font-semibold">
                ✓
            </span>
            {children ?? pace.reached}
        </span>
    );
}

export function GoalMenu({ className = "", view }: { className?: string; view: GoalView }) {
    const { menu } = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    const navigate = useNavigate();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={menu.more({ name: view.name }).value}
                        className={cn("text-muted-foreground size-7 max-sm:size-11", className)}
                        size="icon-sm"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={4} className="w-48 transition-none">
                <DropdownMenuItem
                    onClick={() =>
                        navigate({
                            params: { goalId: view.id },
                            to: "/goals/$goalId",
                            viewTransition: viewTransition("push-left"),
                        })
                    }
                >
                    {menu.open}
                </DropdownMenuItem>
                {view.progress.reached ? null : (
                    <DropdownMenuItem onClick={() => open({ goalId: view.id, kind: "add" })}>
                        {menu.addMoney}
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => open({ goalId: view.id, kind: "edit" })}>{menu.edit}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => open({ goalId: view.id, kind: "delete" })}>
                    {menu.delete}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
