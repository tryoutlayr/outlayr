import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useSearch } from "@tanstack/react-router";
import { Suspense, lazy, useContext, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { periodKeyOf, periodKindOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { daysBetween, money } from "@/lib/ledger";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { KpiBand, KpiCell } from "../kpi-band";
import { SteadyLabel } from "../steady-label";
import { MONTHS_AHEAD } from "./model";
import type { LineStatus } from "./model";
import type { PaceChartProps } from "./pace-chart";
import { PACE_CHART_HEIGHT } from "./pace-chart-size";

const PERCENT = 100;

export function useMonthNames() {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const long = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC", year: "numeric" });
    const short = new Intl.DateTimeFormat(date === "en-GB" ? "en-US" : date, { month: "short", timeZone: "UTC" });
    const month = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC" });
    const capital = (text: string) => `${text.charAt(0).toLocaleUpperCase(date)}${text.slice(1)}`;
    return {
        long: (key: string) => capital(long.format(wallNoon(`${key.slice(0, 7)}-15`))),
        month: (key: string) => capital(month.format(wallNoon(`${key.slice(0, 7)}-15`))),
        short: (key: string) => capital(short.format(wallNoon(`${key.slice(0, 7)}-15`)).replace(".", "")),
    };
}

export function useBudgetMonth() {
    const { ledger, setFilters } = useDashboard();
    const raw = useSearch({ from: "/_account/_app", select: (search) => search.period });
    const current = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    const last = shiftPeriodKey(current, MONTHS_AHEAD);
    const earliest = ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);
    const first = periodKeyOf(earliest, ledger.firstDayOfMonth);
    let key = current;
    if (raw !== undefined && periodKindOf(raw) === "month" && raw <= last) {
        key = raw < first ? first : raw;
    }
    const period = periodOf(key, ledger.firstDayOfMonth);
    const go = (next: string) => setFilters({ period: next === current ? null : next });
    return {
        canNext: key < last,
        canPrev: key > first,
        current,
        first,
        go,
        key,
        last,
        period,
        step: (steps: number) => go(shiftPeriodKey(key, steps)),
    };
}

// An arrow that runs out of months keeps the keyboard's place.
const ARROW =
    "text-muted-foreground hover:text-app-ink size-app-control data-disabled:pointer-events-none data-disabled:opacity-50";

const pad = (value: number) => String(value).padStart(2, "0");

export function MonthStepper() {
    const copy = useIntlayer("dashboard-budgets");
    const names = useMonthNames();
    const month = useBudgetMonth();
    const [open, setOpen] = useState(false);
    const [year, setYear] = useState(() => Number(month.key.slice(0, 4)));
    const firstYear = Number(month.first.slice(0, 4));
    const lastYear = Number(month.last.slice(0, 4));
    // The arrows keep their place while the months between them go by.
    const longest = Array.from({ length: 12 }, (_, index) => names.long(`${month.key.slice(0, 4)}-${pad(index + 1)}`))
        .toSorted((a, b) => b.length - a.length)
        .slice(0, 1);
    const yearMonths = Array.from({ length: 12 }, (_, index) => `${year}-${pad(index + 1)}`);
    return (
        <div className="h-app-control inline-flex items-center gap-0.5 whitespace-nowrap">
            <Button
                aria-label={copy.previous.value}
                className={ARROW}
                disabled={!month.canPrev}
                focusableWhenDisabled
                onClick={() => month.step(-1)}
                size="icon-sm"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.8} />
            </Button>
            <Popover
                onOpenChange={(next) => {
                    setOpen(next);
                    if (next) {
                        setYear(Number(month.key.slice(0, 4)));
                    }
                }}
                open={open}
            >
                <PopoverTrigger render={<Button className="text-app-body gap-1 px-2 font-medium" variant="ghost" />}>
                    <span className="dash-figure">
                        <SteadyLabel className="text-center" options={longest}>
                            {names.long(month.key)}
                        </SteadyLabel>
                    </span>
                    <HugeiconsIcon
                        className="text-muted-foreground"
                        icon={ChevronDownIcon}
                        size={14}
                        strokeWidth={1.8}
                    />
                </PopoverTrigger>
                <PopoverContent align="start" className="w-68" sideOffset={4}>
                    <div className="flex items-center justify-between gap-2">
                        <Button
                            aria-label={copy.month.previousYear.value}
                            disabled={year <= firstYear}
                            onClick={() => setYear((each) => Math.max(firstYear, each - 1))}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={ArrowLeft01Icon} size={15} strokeWidth={1.8} />
                        </Button>
                        <PopoverTitle className="dash-figure text-app-label">{year}</PopoverTitle>
                        <Button
                            aria-label={copy.month.nextYear.value}
                            disabled={year >= lastYear}
                            onClick={() => setYear((each) => Math.min(lastYear, each + 1))}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={ArrowRight01Icon} size={15} strokeWidth={1.8} />
                        </Button>
                    </div>
                    <div className="grid grid-cols-3 gap-0.5">
                        {yearMonths.map((key) => {
                            const disabled = key < month.first || key > month.last;
                            const selected = key === month.key;
                            return (
                                <Button
                                    aria-pressed={selected}
                                    className={cn(
                                        "text-app-label justify-start",
                                        selected && "bg-app-highlight text-app-ink"
                                    )}
                                    disabled={disabled}
                                    key={key}
                                    onClick={() => {
                                        month.go(key);
                                        setOpen(false);
                                    }}
                                    size="sm"
                                    variant="ghost"
                                >
                                    {names.short(key)}
                                </Button>
                            );
                        })}
                    </div>
                </PopoverContent>
            </Popover>
            <Button
                aria-label={copy.next.value}
                className={ARROW}
                disabled={!month.canNext}
                focusableWhenDisabled
                onClick={() => month.step(1)}
                size="icon-sm"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
            </Button>
        </div>
    );
}

export function useMoney() {
    const { ledger } = useDashboard();
    const { showCents } = useContext(LedgerSettingsContext);
    const numberLocale = useNumberLocale();
    return (amount: number, currency?: string, sign?: "always" | "auto") =>
        money(
            amount,
            currency ?? ledger.currency,
            sign,
            showCents && Math.round(amount * PERCENT) % PERCENT !== 0,
            numberLocale
        );
}

export const Dot = ({ color, size = 8 }: { color: string; size?: number }) => (
    <i aria-hidden className="block flex-none rounded-full" style={{ background: color, height: size, width: size }} />
);

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Share of the window elapsed through today, inclusive, for the meter's today tick. */
export function todayShareOf(from: string, to: string, today: string) {
    if (today < from || today > to) {
        return null;
    }
    return (daysBetween(from, today) + 1) / (daysBetween(from, to) + 1);
}

/** Used against the effective limit; past it the rest reads in danger ink. */
export function Meter({
    color,
    label,
    limit,
    spent,
    todayShare = null,
    className,
}: {
    color: string;
    label?: string;
    limit: number;
    spent: number;
    todayShare?: number | null;
    className?: string;
}) {
    const over = spent > limit;
    let share = 0;
    if (limit > 0) {
        share = over ? limit / spent : spent / limit;
    }
    const fill = clamp(share);
    const overShare = over ? 1 - fill : 0;
    // SAFETY: --bar is a custom property the meter styles read; CSSProperties does not list it.
    const style = { "--bar": color } as CSSProperties;
    return (
        <span
            aria-hidden={label === undefined ? true : undefined}
            className={cn("relative block h-2 w-full overflow-hidden rounded-full", className)}
            style={{ backgroundColor: `color-mix(in oklab, ${color} 22%, transparent)` }}
        >
            <Progress
                aria-label={label}
                className="app-home-meter absolute inset-0 m-0 h-full w-full gap-0 [&_[data-slot=progress-indicator]]:rounded-full [&_[data-slot=progress-indicator]]:bg-(--bar) [&>[data-slot=progress-track]]:h-full [&>[data-slot=progress-track]]:bg-transparent"
                style={style}
                value={fill * PERCENT}
            />
            {overShare > 0 ? (
                <ChartSpan
                    aria-hidden
                    className="bg-app-danger-text absolute inset-y-0 end-0 block rounded-e-full"
                    value={overShare * PERCENT}
                />
            ) : null}
            {todayShare === null ? null : (
                <ChartSpan
                    aria-hidden
                    className="bg-app-ink absolute inset-y-0 block w-px -translate-x-1/2 motion-safe:animate-[app-dissolve-in_var(--duration-app-dissolve)_var(--ease-app-dissolve)_both]"
                    dimension="left"
                    value={clamp(todayShare) * PERCENT}
                />
            )}
        </span>
    );
}

/** On track, near limit, out on a day or over, as text so it reads without color. */
export function StatusText({
    className,
    outDate,
    projected = false,
    status,
}: {
    className?: string;
    outDate?: string | null;
    projected?: boolean;
    status: LineStatus;
}) {
    const copy = useIntlayer("dashboard-budgets");
    const date = useDateFormat();
    if (status === "over") {
        return <span className={`text-app-danger-text ${className ?? ""}`}>{copy.month.overLimit}</span>;
    }
    if (status === "near") {
        return <span className={`text-app-warn ${className ?? ""}`}>{copy.month.near}</span>;
    }
    if (status === "held") {
        return <span className={className}>{copy.status.held}</span>;
    }
    if (status === "notStarted") {
        return <span className={className}>{projected ? copy.month.projected : copy.month.planned}</span>;
    }
    if (outDate) {
        return (
            <span className={`text-app-warn ${className ?? ""}`}>{copy.month.out({ date: date.day(outDate) })}</span>
        );
    }
    return <span className={className}>{copy.status.onTrack}</span>;
}

/** Projected spend beside its outcome, in one stable lane. */
export function ForecastCell({
    amount,
    className,
    status,
}: {
    amount: ReactNode;
    className?: string;
    status?: ReactNode;
}) {
    return (
        <span className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-2 text-end", className)}>
            <span className="dash-figure text-app-body min-w-0 whitespace-nowrap">{amount}</span>
            <span className="text-app-label min-w-0 truncate">{status}</span>
        </span>
    );
}

export function PlanFigures({ children }: { children: ReactNode }) {
    return (
        <KpiBand className="border-app-rule @[48rem]:[&>div+div]:border-app-rule @container grid-cols-2 gap-y-4 pb-4 @[36rem]:grid-cols-3 @[48rem]:grid-cols-4 @[48rem]:gap-y-0 @[48rem]:[&>div]:px-4 @[48rem]:[&>div+div]:border-s @[48rem]:[&>div:first-child]:ps-0">
            {children}
        </KpiBand>
    );
}

export function PlanFigure({
    color,
    icon,
    label,
    tone,
    value,
}: {
    color: string;
    icon: IconSvgElement;
    label: ReactNode;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <KpiCell
            className="px-1 py-0"
            label={
                <>
                    <HugeiconsIcon className="shrink-0" icon={icon} size={15} strokeWidth={1.7} style={{ color }} />
                    {label}
                </>
            }
            labelClassName="flex items-center gap-1.5 text-inherit [overflow-wrap:anywhere]"
            value={value}
            valueClassName={cn(
                "text-app-title @[44rem]:text-app-heading mt-1 font-semibold [overflow-wrap:anywhere] whitespace-normal",
                tone
            )}
        />
    );
}

export function RowMenu({
    children,
    className,
    label,
    onOpenChange,
}: {
    children: ReactNode;
    className?: string;
    label: string;
    onOpenChange?: (open: boolean) => void;
}) {
    return (
        <DropdownMenu onOpenChange={onOpenChange}>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={label}
                        className={cn("text-muted-foreground hover:text-app-ink -me-1.5", className)}
                        size="icon-sm"
                        variant="ghost"
                    />
                }
            >
                <HugeiconsIcon icon={MoreHorizontalIcon} size={18} strokeWidth={1.6} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56" sideOffset={4}>
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

const LazyPaceChart = lazy(async () => {
    const { PaceChart: chart } = await import("./pace-chart");
    return { default: chart };
});

/** Recharts loads with the chart, never with the pages that import these parts. */
export function PaceChart(props: PaceChartProps) {
    const height = props.height ?? PACE_CHART_HEIGHT;
    return (
        <Suspense fallback={<div aria-hidden className="w-full" style={{ height }} />}>
            <LazyPaceChart {...props} />
        </Suspense>
    );
}
