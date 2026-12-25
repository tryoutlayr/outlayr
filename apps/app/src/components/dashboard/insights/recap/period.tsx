import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { lastClosedPeriodKey, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import { CONTROL } from "../shell/control";
import { earliestDayOf, MonthGrid } from "../shell/period";

/** The closed month Recap reads: the latest closed one by default, or a chosen earlier month. */
export function useClosedMonth() {
    const { filters, ledger, setFilters } = useDashboard();
    const latest = lastClosedPeriodKey(ledger.today, ledger.firstDayOfMonth);
    const key = filters.period.key < filters.currentKey ? filters.period.key : latest;
    const month = filters.period.key === key ? filters.period : periodOf(key, ledger.firstDayOfMonth);
    const earliest = earliestDayOf(ledger);
    const step = (steps: number) => setFilters({ period: shiftPeriodKey(key, steps) });
    return { atEnd: key >= latest, atStart: month.from <= earliest, month, step };
}

/** The Recap month stepper, styled like the header's period control. */
export function RecapPeriod({
    atEnd,
    atStart,
    month,
    step,
}: {
    atEnd: boolean;
    atStart: boolean;
    month: Period;
    step: (steps: number) => void;
}) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const copy = useIntlayer("dashboard-insights-recap").month;
    const [open, setOpen] = useState(false);
    const label = `${fmt.month(month.key)} ${month.key.slice(0, 4)}`;
    return (
        <div className="flex min-w-0 items-center gap-0.5">
            <Button
                aria-label={copy.previous.value}
                className="size-8"
                disabled={atStart}
                onClick={() => step(-1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
            </Button>
            <Popover onOpenChange={setOpen} open={open}>
                <PopoverTrigger
                    aria-label={`${copy.label.value}: ${label}`}
                    className={cn(CONTROL, "min-w-24 justify-between sm:min-w-36")}
                    type="button"
                >
                    <span className="max-w-40 truncate">{label}</span>
                    <HugeiconsIcon
                        className="text-muted-foreground pointer-events-none size-4 shrink-0"
                        icon={ArrowDown01Icon}
                        strokeWidth={2}
                    />
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto min-w-64 gap-0 p-2" sideOffset={6}>
                    <MonthGrid
                        key={`${month.key}:${open ? "open" : "closed"}`}
                        latest={lastClosedPeriodKey(ledger.today, ledger.firstDayOfMonth)}
                        next={copy.next.value}
                        onDone={() => setOpen(false)}
                        previous={copy.previous.value}
                        span={month}
                    />
                </PopoverContent>
            </Popover>
            <Button
                aria-label={copy.next.value}
                className="size-8"
                disabled={atEnd}
                onClick={() => step(1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowRight01Icon} size={16} />
            </Button>
        </div>
    );
}
