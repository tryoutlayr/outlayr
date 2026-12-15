import { usePeriodHeading, usePeriodTitle } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PeriodPopup } from "@/components/dashboard/shell/period-popup";
import type { PopoverAnchor } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PeriodLinkProps {
    anchor?: PopoverAnchor;
    className?: string;
}

/** Inline period title for Home's sentence: opens the picker on desktop and a bottom drawer on mobile. */
export function PeriodLink({ anchor, className }: PeriodLinkProps = {}) {
    const { filters, ledger } = useDashboard();
    const heading = usePeriodHeading();
    const monthTitle = usePeriodTitle(ledger.firstDayOfMonth, "");
    const label = filters.choice === null ? monthTitle(filters.period) : heading;
    return (
        <PeriodPopup
            align="end"
            anchor={anchor}
            ranges
            render={
                <button
                    aria-label={label}
                    className={cn(
                        "text-app-body text-app-ink decoration-app-rule rounded-app-xs hover:text-app-ink data-popup-open:text-app-tint inline cursor-pointer border-0 bg-transparent p-0 align-baseline font-mono tabular-nums underline decoration-1 underline-offset-4 transition-colors duration-150",
                        className
                    )}
                    type="button"
                />
            }
        >
            {label}
        </PeriodPopup>
    );
}
