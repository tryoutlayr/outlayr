import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useIntlayer } from "react-intlayer";

import { ChangingAmount } from "@/components/dashboard/changing-money";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { flowMotion } from "@/components/ui/flow-motion";
import { SwapText } from "@/components/ui/swap-text";
import { weekKeyOf } from "@/lib/dashboard-series-period";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat, useMetaValue } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { useDateFormat, useRangeTitle, useWholeMoney } from "../home/format";
import type { FoldedRow } from "../home/rows";
import { weekSpending } from "./model";
import type { Range } from "./options";
import { QuickExpense } from "./quick-expense";

interface ExpenseWeekProps {
    fresh: boolean;
    onAdd: () => void;
    onWeek: (range: Range) => void;
    range: Range | null;
    weekRows: (week: Range) => readonly FoldedRow[];
}

export function ExpenseWeek({ fresh, onAdd, onWeek, range, weekRows }: ExpenseWeekProps) {
    const { ledger } = useDashboard();
    const { today, firstWeekday, currency } = ledger;
    const { quick, today: todayLabel } = useIntlayer("dashboard-transactions");
    const date = useDateFormat();
    const rangeTitle = useRangeTitle();
    const { money } = useDisplayFormat();
    const hidden = useMetaValue("hideAmounts") === "true";
    const { compact } = useWholeMoney(currency);
    const anchor = range && today > range.to ? range.to : today;
    const start = range && anchor < range.from ? range.from : anchor;
    const from = weekKeyOf(fresh ? today : start, firstWeekday);
    const rows = weekRows({ from, to: addDays(from, 6) });
    const { days, spent, to } = weekSpending(ledger, rows, from);
    const peak = Math.max(...days.map((item) => item.spent));
    const shift = (by: number) => onWeek({ from: addDays(from, by), to: addDays(to, by) });
    const current = today >= from && today <= to;
    const amount = (value: number) => (hidden ? "•••" : money(value, currency));
    const daily = (day: string, value: number) => {
        if (fresh) {
            return date.dayNumber(day);
        }
        const full = value === 0 && !hidden ? "-" : amount(value);
        const short = hidden || full.length < 7 ? full : compact(value);
        return (
            <>
                <span className="max-sm:sr-only">
                    <SwapText swapKey={full}>{full}</SwapText>
                </span>
                <span className="sm:hidden" aria-hidden>
                    <SwapText swapKey={short}>{short}</SwapText>
                </span>
            </>
        );
    };
    return (
        <div
            className={cn(
                "flex min-w-0 shrink-0 flex-col gap-4 pb-2",
                fresh ? "mx-auto w-full max-w-3xl pt-[clamp(2rem,12vh,7rem)]" : "pt-4"
            )}
            ref={flowMotion}
        >
            {fresh ? (
                <div className="flex items-center justify-between">
                    <h2 className="text-app-compact font-semibold">{todayLabel}</h2>
                    <span className="text-app-label text-app-muted font-mono">{date.weekday(today)}</span>
                </div>
            ) : (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1" data-flow-group>
                    <div className="text-app-body flex flex-wrap items-baseline gap-x-1.5" data-flow-group>
                        <span className="font-figures text-app-tint text-app-figure wrap-anywhere tabular-nums sm:text-4xl">
                            <ChangingAmount>{amount(spent)}</ChangingAmount>
                        </span>
                        <SwapText swapKey={current}>{current ? quick.spent : quick.weekSpent}</SwapText>
                    </div>
                    <div
                        className="text-app-label ms-auto flex items-center gap-1 font-mono tabular-nums"
                        data-flow-group
                    >
                        <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={quick.previous.value}
                            onClick={() => shift(-7)}
                        >
                            <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
                        </Button>
                        <SwapText swapKey={from}>{rangeTitle({ from, to })}</SwapText>
                        <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={quick.next.value}
                            onClick={() => shift(7)}
                        >
                            <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                        </Button>
                    </div>
                </div>
            )}
            <div className="grid grid-cols-7 gap-1 sm:gap-3">
                {days.map(({ day, spent: value }) => (
                    <div
                        key={date.weekdayShort(day)}
                        aria-current={day === today ? "date" : undefined}
                        className={cn(
                            "text-app-caption sm:text-app-label flex min-w-0 flex-col justify-between gap-2 border border-transparent px-0.5 py-2 transition-colors sm:px-2 sm:py-2.5",
                            day === today ? "bg-card border-app-tint rounded-app-sm" : "border-t-app-rule",
                            fresh && "gap-5"
                        )}
                    >
                        <div className="flex min-w-0 flex-col items-center gap-0.5 @4xl:flex-row @4xl:gap-1.5">
                            <span className="text-app-muted max-w-full truncate">
                                {!fresh && day === today ? (
                                    <>
                                        {/* Beside an amount there is room for the long word only in a wide box. */}
                                        <span className="@4xl:hidden @6xl:inline">{todayLabel}</span>
                                        <span className="hidden @4xl:inline @6xl:hidden">{date.weekdayShort(day)}</span>
                                    </>
                                ) : (
                                    date.weekdayShort(day)
                                )}
                            </span>
                            <span
                                className={cn(
                                    "max-w-full min-w-0 truncate font-mono font-medium tabular-nums max-sm:text-[10px]",
                                    !fresh && "@4xl:ms-auto @4xl:shrink-0"
                                )}
                                title={fresh ? date.day(day) : amount(value)}
                            >
                                {daily(day, value)}
                            </span>
                        </div>
                        <div className="bg-app-rule h-1 overflow-hidden rounded-full" aria-hidden>
                            <div
                                className="bg-app-trace h-full origin-left motion-safe:transition-transform motion-safe:duration-200"
                                style={{ transform: `scaleX(${hidden || peak === 0 ? 0 : value / peak})` }}
                            />
                        </div>
                    </div>
                ))}
            </div>
            {fresh ? (
                <div className="mt-5 space-y-2">
                    <h2 className="text-app-heading sm:text-app-display font-semibold">{quick.last}</h2>
                    <p className="text-app-body text-muted-foreground">{quick.hint}</p>
                </div>
            ) : null}
            <QuickExpense fresh={fresh} />
            {fresh ? (
                <Button className="self-start" type="button" variant="ghost" onClick={onAdd}>
                    {quick.full}
                </Button>
            ) : null}
        </div>
    );
}
