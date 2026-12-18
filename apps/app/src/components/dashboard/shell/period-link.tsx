import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react";

import { usePeriodHeading, usePeriodTitle } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Dashboard } from "@/components/dashboard/shell/dashboard";
import { PeriodPopup } from "@/components/dashboard/shell/period-popup";
import type { PopoverAnchor } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PeriodLinkProps {
    anchor?: PopoverAnchor;
    ariaLabel?: string;
    className?: string;
    label?: string;
    scoped?: Dashboard;
    variant?: "link" | "quiet";
}

/** Inline period title for Home's sentence: opens the picker on desktop and a bottom drawer on mobile. */
export function PeriodLink({
    anchor,
    ariaLabel,
    className,
    label: shown,
    scoped,
    variant = "link",
}: PeriodLinkProps = {}) {
    const { filters, ledger } = useDashboard();
    const heading = usePeriodHeading();
    const monthTitle = usePeriodTitle(ledger.firstDayOfMonth, "");
    const label = shown ?? (filters.choice === null ? monthTitle(filters.period) : heading);
    return (
        <PeriodPopup
            align="end"
            anchor={anchor}
            ranges
            scoped={scoped}
            render={
                <button
                    aria-label={ariaLabel ?? label}
                    className={cn(
                        variant === "quiet"
                            ? "text-app-label text-muted-foreground hover:bg-app-hover data-popup-open:bg-app-hover data-popup-open:text-app-ink rounded-app-sm inline-flex h-9 cursor-pointer items-center gap-1 border-0 bg-transparent px-1.5 font-mono font-normal tabular-nums transition-colors duration-(--duration-app-press)"
                            : "text-app-body text-app-ink decoration-app-rule rounded-app-xs hover:text-app-ink data-popup-open:text-app-tint inline cursor-pointer border-0 bg-transparent p-0 align-baseline font-mono tabular-nums underline decoration-1 underline-offset-4 transition-colors duration-(--duration-app-press)",
                        className
                    )}
                    type="button"
                />
            }
        >
            {label}
            {variant === "quiet" ? (
                <HugeiconsIcon aria-hidden className="shrink-0" icon={ArrowDown01Icon} size={12} strokeWidth={2} />
            ) : null}
        </PeriodPopup>
    );
}
