import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

const PERCENT = 100;

/** What was spent against a limit. The bar stops at the limit, so the row beside it states an exact overage. */
export function BudgetMeter({
    className,
    color,
    index = 0,
    left,
    limit,
    name,
    spent,
    todayShare = null,
}: {
    /** The track's height and color. */
    className?: string;
    color: string;
    index?: number;
    /** The amount the row prints, below zero when over. Null when `limit` is only the scale the bar is drawn on. */
    left: number | null;
    limit: number;
    name: string;
    spent: number;
    todayShare?: number | null;
}) {
    const copy = useIntlayer("budget-meter");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const say = (amount: number) => money(amount, ledger.currency);
    const said =
        left === null
            ? say(spent)
            : (left < 0 ? copy.over : copy.left)({ amount: say(Math.abs(left)), limit: say(limit), spent: say(spent) })
                  .value;
    // A meter needs a range, and a limit of zero has none: anything spent fills it.
    const range = limit > 0 ? { max: limit, value: spent } : { max: 1, value: spent > 0 ? 1 : 0 };
    return (
        <Meter
            {...range}
            aria-label={name}
            className="relative block"
            getValueLabel={() => said}
            style={{ "--bar": color, "--i": index }}
        >
            <MeterTrack className={cn("bg-[color-mix(in_oklab,var(--bar)_22%,transparent)]", className)}>
                <MeterIndicator className="app-meter-in bg-(--bar) transition-[width] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) motion-reduce:transition-none" />
            </MeterTrack>
            {todayShare === null ? null : (
                <span
                    aria-hidden
                    className="bg-app-ink absolute -inset-y-1 -ml-[0.5px] block w-px shadow-[1px_0_var(--color-app-bg),-1px_0_var(--color-app-bg)] transition-[left] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) motion-safe:animate-[app-dissolve-in_var(--duration-app-dissolve)_var(--ease-app-dissolve)_both] motion-reduce:transition-none"
                    style={{ left: `${todayShare * PERCENT}%` }}
                />
            )}
        </Meter>
    );
}

/**
 * "Today" centered over the markers below it, after an optional heading. The word stops at the heading and at the
 * column's end, while the caret stays on the exact day.
 */
export function TodayLabel({
    children,
    className,
    share,
}: {
    children?: ReactNode;
    className?: string;
    share: number;
}) {
    const copy = useIntlayer("budget-meter");
    const before = share * PERCENT;
    const after = PERCENT - before;
    // Each side gives up half of the word's width: flex shrinks by basis times factor, so the factors are swapped.
    return (
        <span className={cn("relative flex", className)}>
            <span
                className={cn("min-w-max", children !== undefined && "pe-1")}
                style={{ flexBasis: `${before}%`, flexShrink: Math.max(after, 1) }}
            >
                {children}
            </span>
            <span aria-hidden className="shrink-0">
                {copy.today}
            </span>
            <span style={{ flexBasis: `${after}%`, flexShrink: before }} />
            <span
                aria-hidden
                className="border-t-app-ink absolute top-full -ml-1 size-0 border-x-4 border-t-4 border-x-transparent"
                style={{ left: `${before}%` }}
            />
        </span>
    );
}

/** Names the marker where bars have no heading to carry the word. */
export function TodayKey({ className }: { className?: string }) {
    const copy = useIntlayer("budget-meter");
    return (
        <span aria-hidden className={cn("inline-flex items-center gap-1.5", className)}>
            <span className="bg-app-ink h-2.75 w-px" />
            {copy.today}
        </span>
    );
}
