import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useSearch } from "@tanstack/react-router";
import { useContext, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { Line, LineChart, ReferenceDot, ReferenceLine, Text, XAxis, YAxis } from "recharts";
import type { XAxisTickContentProps } from "recharts";

import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { periodKeyOf, periodKindOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays, daysBetween, money } from "@/lib/ledger";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { MONTHS_AHEAD } from "./model";
import type { LineStatus } from "./model";

const PERCENT = 100;
const PACE_PLOT = { height: 174, width: 610 };
const CHART_LEFT = 52;
const NEAR_DAY_TICKS = 8;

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

const pad = (value: number) => String(value).padStart(2, "0");

export function MonthStepper() {
    const copy = useIntlayer("dashboard-budgets");
    const names = useMonthNames();
    const month = useBudgetMonth();
    const [open, setOpen] = useState(false);
    const [year, setYear] = useState(() => Number(month.key.slice(0, 4)));
    const firstYear = Number(month.first.slice(0, 4));
    const lastYear = Number(month.last.slice(0, 4));
    const yearMonths = Array.from({ length: 12 }, (_, index) => `${year}-${pad(index + 1)}`);
    return (
        <div className="h-app-control inline-flex items-center gap-0.5 whitespace-nowrap">
            <Button
                aria-label={copy.previous.value}
                className="text-muted-foreground hover:text-app-ink size-app-control"
                disabled={!month.canPrev}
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
                    <span className="dash-figure">{names.long(month.key)}</span>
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
                className="text-muted-foreground hover:text-app-ink size-app-control"
                disabled={!month.canNext}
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
    return (amount: number, currency = ledger.currency, sign?: "always" | "auto") =>
        money(amount, currency, sign, showCents && Math.round(amount * PERCENT) % PERCENT !== 0, numberLocale);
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
                <i
                    aria-hidden
                    className="bg-app-danger-text absolute inset-y-0 end-0 block rounded-e-full"
                    style={{ width: `${overShare * PERCENT}%` }}
                />
            ) : null}
            {todayShare === null ? null : (
                <i
                    aria-hidden
                    className="bg-app-ink absolute inset-y-0 block w-px motion-safe:animate-[app-dissolve-in_var(--duration-app-dissolve)_var(--ease-app-dissolve)_both]"
                    style={{ left: `calc(${clamp(todayShare) * PERCENT}% - 0.5px)` }}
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

export function KpiBand({
    children,
    className,
    plan = false,
}: {
    children: ReactNode;
    className?: string;
    plan?: boolean;
}) {
    return (
        <dl
            className={cn(
                "rounded-app-2xl border-app-rule bg-app-group @container grid min-w-0 grid-cols-1 gap-3 border p-4 @[36rem]:grid-cols-3",
                plan && "@[48rem]:grid-cols-4",
                className
            )}
        >
            {children}
        </dl>
    );
}

export function KpiCell({
    children,
    color,
    icon,
    label,
    secondary = false,
    tone = "",
    value,
}: {
    children?: ReactNode;
    color: string;
    icon: IconSvgElement;
    label: ReactNode;
    secondary?: boolean;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <div className={cn("min-w-0 px-1", secondary && "hidden @[36rem]:block")}>
            <dt className="text-app-label flex min-w-0 items-center gap-1.5 font-medium [overflow-wrap:anywhere]">
                <HugeiconsIcon className="shrink-0" icon={icon} size={15} strokeWidth={1.7} style={{ color }} />
                {label}
            </dt>
            <dd
                className={cn(
                    "dash-figure text-app-title @[44rem]:text-app-heading mt-1 font-semibold [overflow-wrap:anywhere] whitespace-normal",
                    tone
                )}
            >
                {value}
            </dd>
            {children ? (
                <dd className="text-muted-foreground text-app-caption mt-1 hidden min-w-0 @[36rem]:block [&_span]:[overflow-wrap:anywhere] [&_span]:whitespace-normal">
                    {children}
                </dd>
            ) : null}
        </div>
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

function chartTop(value: number) {
    if (!(value > 0)) {
        return 1;
    }
    const base = 10 ** Math.floor(Math.log10(value));
    const step = value / base < 2 ? base / 10 : base / 2;
    return Math.ceil((value * 1.04) / step) * step;
}

interface PaceDatum {
    actual: number | null;
    day: string;
    even: number | null;
    forecast: number | null;
}

function PaceTick({
    index,
    payload,
    textAnchor,
    tickFormatter,
    verticalAnchor,
    visibleTicksCount,
    x,
    y,
}: XAxisTickContentProps) {
    const value = String(payload.value);
    const label = tickFormatter?.(value, index) ?? value;
    let anchor = textAnchor;
    if (index === 0) {
        anchor = "start";
    } else if (index === visibleTicksCount - 1) {
        anchor = "end";
    }
    return (
        <Text
            className="text-app-caption"
            fill="var(--color-app-muted)"
            style={{ fontFamily: "var(--font-app-mono)", fontVariantNumeric: "tabular-nums" }}
            textAnchor={anchor}
            verticalAnchor={verticalAnchor}
            x={x}
            y={y}
        >
            {label}
        </Text>
    );
}

function paceTickIndexes(phase: "ahead" | "closed" | "current", total: number, todayIndex: number | null) {
    if (total <= 1) {
        return [0];
    }
    const last = total - 1;
    if (phase === "current" && todayIndex !== null) {
        return [...new Set([0, Math.floor(total / 4), todayIndex, last])].filter(
            (index) => index >= 0 && index <= last
        );
    }
    if (phase === "closed") {
        return [...new Set([0, Math.round(last / 3), Math.round((2 * last) / 3), last])];
    }
    const ticks = [0];
    for (let index = NEAR_DAY_TICKS - 1; index < last; index += NEAR_DAY_TICKS) {
        ticks.push(index);
    }
    ticks.push(last);
    return [...new Set(ticks)];
}

/** Cumulative spending through the window, an even-pace guide, the projection and today's dot. */
export function PaceChart({
    currency,
    daily,
    forecast = null,
    from,
    height = PACE_PLOT.height,
    label,
    limit,
    today,
    total,
}: {
    currency: string;
    daily: readonly number[];
    forecast?: number | null;
    from: string;
    height?: number;
    label: string;
    limit: number | null;
    today?: string;
    total: number;
}) {
    const copy = useIntlayer("dashboard-budgets");
    const date = useDateFormat();
    const { whole } = useWholeMoney(currency);
    const lastDay = addDays(from, Math.max(0, total - 1));
    const resolvedToday =
        today ?? (daily.length > 0 && daily.length < total ? addDays(from, daily.length - 1) : undefined);
    let phase: "ahead" | "closed" | "current" = "closed";
    if (resolvedToday !== undefined) {
        if (resolvedToday < from) {
            phase = "ahead";
        } else if (resolvedToday > lastDay) {
            phase = "closed";
        } else {
            phase = "current";
        }
    }
    const todayIndex =
        phase === "current" && resolvedToday !== undefined
            ? Math.max(0, Math.min(total - 1, daysBetween(from, resolvedToday)))
            : null;
    const todayValue = todayIndex === null ? null : (daily[todayIndex] ?? daily.at(-1) ?? null);
    const maxValue = Math.max(limit ?? 0, ...daily, forecast ?? 0);
    const top = chartTop(maxValue);
    const ticks = [0, top / 2, top];
    const data: PaceDatum[] = Array.from({ length: total }, (_, index) => {
        const day = addDays(from, index);
        const actual = index < daily.length ? (daily[index] ?? null) : null;
        let projected: number | null = null;
        if (
            phase === "current" &&
            todayIndex !== null &&
            forecast !== null &&
            todayValue !== null &&
            index >= todayIndex
        ) {
            const span = Math.max(1, total - 1 - todayIndex);
            projected = todayValue + ((forecast - todayValue) * (index - todayIndex)) / span;
        }
        let even: number | null = null;
        if (limit !== null && limit > 0) {
            if (total > 1) {
                even = (limit * index) / (total - 1);
            } else if (index === 0) {
                even = limit;
            }
        }
        return { actual, day, even, forecast: projected };
    });
    const xTicks = paceTickIndexes(phase, total, todayIndex);
    const formatTick = (value: string, index: number) => {
        if (phase === "ahead") {
            return date.day(value);
        }
        if (index === 0) {
            return date.day(value);
        }
        if (phase === "current" && todayIndex !== null && index === todayIndex) {
            return copy.month.today.value;
        }
        if (phase === "current" || phase === "closed") {
            return date.dayNumber(value);
        }
        return date.day(value);
    };
    const config = {
        actual: { color: "var(--color-app-ink)", label: copy.kpi.spent.value },
        even: { color: "var(--color-app-muted)", label: copy.pace.even.value },
        forecast: { color: "var(--color-app-ink)", label: copy.side.forecast.value },
    };
    return (
        <figure aria-label={label} className="m-0 w-full min-w-0">
            <div className="app-chart-in w-full" style={{ height }}>
                <ChartContainer
                    className="h-full w-full"
                    config={config}
                    initialDimension={{ height, width: PACE_PLOT.width }}
                >
                    <LineChart data={data} margin={{ bottom: 4, left: 0, right: 8, top: 8 }}>
                        <XAxis
                            axisLine={false}
                            dataKey="day"
                            interval={0}
                            tick={PaceTick}
                            tickFormatter={formatTick}
                            tickLine={false}
                            ticks={xTicks.map((index) => addDays(from, index))}
                        />
                        <YAxis
                            axisLine={false}
                            tick={{
                                fill: "var(--color-app-muted)",
                                fontFamily: "var(--font-app-mono)",
                                fontSize: 11,
                            }}
                            tickFormatter={(value) => whole(Number(value))}
                            tickLine={false}
                            ticks={ticks}
                            width={CHART_LEFT}
                        />
                        {ticks.map((level) => (
                            <ReferenceLine
                                key={level}
                                stroke="var(--color-app-rule)"
                                strokeDasharray="3 4"
                                strokeWidth={1}
                                y={level}
                            />
                        ))}
                        <ChartTooltip
                            content={
                                <ChartTooltipContent
                                    className="min-w-36"
                                    itemCaption={(item) => {
                                        // SAFETY: Recharts puts each Line's data row object in payload.
                                        const datum = item.payload as PaceDatum | undefined;
                                        return datum ? date.full(datum.day) : undefined;
                                    }}
                                    valueFormatter={(value) => whole(Number(value))}
                                />
                            }
                            cursor={{ stroke: "var(--color-app-rule)", strokeDasharray: "3 3", strokeWidth: 1 }}
                        />
                        {limit !== null && limit > 0 ? (
                            <Line
                                activeDot={false}
                                dataKey="even"
                                dot={false}
                                isAnimationActive={false}
                                name="even"
                                stroke="var(--color-app-muted)"
                                strokeDasharray="5 5"
                                strokeWidth={1.5}
                                type="linear"
                            />
                        ) : null}
                        {phase === "ahead" ? null : (
                            <Line
                                activeDot={{
                                    fill: "var(--color-app-ink)",
                                    r: 3.5,
                                    stroke: "var(--color-app-bg)",
                                    strokeWidth: 2,
                                }}
                                dataKey="actual"
                                dot={false}
                                isAnimationActive={false}
                                name="actual"
                                stroke="var(--color-app-ink)"
                                strokeWidth={2.2}
                                type="linear"
                            />
                        )}
                        {phase === "current" && forecast !== null ? (
                            <Line
                                activeDot={false}
                                dataKey="forecast"
                                dot={false}
                                isAnimationActive={false}
                                name="forecast"
                                stroke="var(--color-app-ink)"
                                strokeDasharray="2 4"
                                strokeWidth={1.5}
                                type="linear"
                            />
                        ) : null}
                        {todayIndex !== null && todayValue !== null ? (
                            <ReferenceDot
                                fill="var(--color-app-ink)"
                                r={4}
                                stroke="var(--color-app-bg)"
                                strokeWidth={2}
                                x={addDays(from, todayIndex)}
                                y={todayValue}
                            />
                        ) : null}
                    </LineChart>
                </ChartContainer>
            </div>
            <table className="sr-only">
                <caption>{label}</caption>
                <thead>
                    <tr>
                        <th scope="col">{copy.columns.date.value}</th>
                        <th scope="col">{copy.kpi.spent.value}</th>
                        <th scope="col">{copy.pace.even.value}</th>
                        <th scope="col">{copy.side.forecast.value}</th>
                    </tr>
                </thead>
                <tbody>
                    {data.map((datum) => (
                        <tr key={datum.day}>
                            <th scope="row">{date.full(datum.day)}</th>
                            <td>{datum.actual === null ? "" : whole(datum.actual)}</td>
                            <td>{datum.even === null ? "" : whole(datum.even)}</td>
                            <td>{datum.forecast === null ? "" : whole(datum.forecast)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </figure>
    );
}
