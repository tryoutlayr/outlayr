import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import {
    daysFrom,
    periodKeyIn,
    periodKeyOf,
    periodKindOf,
    periodOf,
    shiftPeriodKey,
} from "@/lib/dashboard-series-period";
import type { Period, PeriodKind } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import { CONTROL } from "./control";

const KINDS = ["week", "month", "year"] as const satisfies readonly PeriodKind[];
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const ITEM = "rounded-app-xs h-8 min-w-0 justify-center px-2 text-app-label font-medium";

const earliestDayOf = (ledger: Pick<Ledger, "rows" | "today">) =>
    ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);

function usePeriodStep(span: Period) {
    const { ledger, setFilters } = useDashboard();
    const kind = periodKindOf(span.key) ?? "month";
    const current = periodKeyIn(kind, ledger.today, ledger);
    const earliest = earliestDayOf(ledger);
    const step = (steps: number) => setFilters({ period: shiftPeriodKey(span.key, steps) });
    return { atEnd: span.key >= current, atStart: span.from <= earliest, step };
}

function KindSwitch({ span }: { span: Period }) {
    const { ledger, setFilters } = useDashboard();
    const { kinds } = useIntlayer("dashboard-insights-bar");
    const { filters } = useIntlayer("dashboard");
    const anchor = span.to < ledger.today ? span.to : ledger.today;
    return (
        <Tabs
            className="min-w-0 gap-0"
            onValueChange={(next) => {
                if (next === "week" || next === "month" || next === "year") {
                    setFilters({ period: periodKeyIn(next, anchor, ledger) });
                }
            }}
            value={periodKindOf(span.key) ?? "month"}
        >
            <TabsList
                aria-label={filters.period.value}
                className="bg-app-rail rounded-app-sm inline-flex h-auto w-fit gap-0.5 p-[3px] group-data-horizontal/tabs:h-auto"
                variant="default"
            >
                {KINDS.map((kind) => (
                    <TabsTrigger
                        className="text-muted-foreground hover:text-app-ink data-active:bg-app-group data-active:text-app-ink rounded-app-xs text-app-label h-7 min-w-0 flex-none px-2.5 font-medium whitespace-nowrap group-data-[variant=default]/tabs-list:data-active:shadow-(--shadow-app-segment)"
                        key={kind}
                        value={kind}
                    >
                        {kinds[kind]}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function GridItem({
    children,
    disabled,
    label,
    onClick,
    selected,
}: {
    children: ReactNode;
    disabled?: boolean;
    label: string;
    onClick: () => void;
    selected: boolean;
}) {
    return (
        <Button
            aria-label={label}
            aria-pressed={selected}
            className={cn(ITEM, selected ? "bg-app-fill text-app-ink" : "text-muted-foreground hover:text-app-ink")}
            disabled={disabled}
            onClick={onClick}
            size="sm"
            type="button"
            variant={selected ? "secondary" : "ghost"}
        >
            {children}
        </Button>
    );
}

function MonthGrid({ onDone, span }: { onDone: () => void; span: Period }) {
    const { ledger, setFilters } = useDashboard();
    const { previous, next } = useIntlayer("dashboard-insights-bar");
    const fmt = useInsightsFormat(ledger);
    const [year, setYear] = useState(() => Number(span.key.slice(0, 4)));
    const earliest = earliestDayOf(ledger);
    const earliestMonthKey = periodKeyOf(earliest, ledger.firstDayOfMonth);
    const currentMonthKey = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    const minYear = Number(earliestMonthKey.slice(0, 4));
    const maxYear = Number(currentMonthKey.slice(0, 4));
    const pick = (key: string) => {
        setFilters({ period: key });
        onDone();
    };
    return (
        <div className="flex w-64 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-1">
                <Button
                    aria-label={previous.value}
                    className="size-7"
                    disabled={year <= minYear}
                    onClick={() => setYear((value) => value - 1)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowLeft01Icon} size={14} />
                </Button>
                <span className="text-app-label text-app-ink font-medium">{year}</span>
                <Button
                    aria-label={next.value}
                    className="size-7"
                    disabled={year >= maxYear}
                    onClick={() => setYear((value) => value + 1)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowRight01Icon} size={14} />
                </Button>
            </div>
            <div className="grid grid-cols-3 gap-1">
                {MONTHS.map((month) => {
                    const key = `${year}-${String(month).padStart(2, "0")}`;
                    const selected = key === span.key;
                    return (
                        <GridItem
                            disabled={key < earliestMonthKey || key > currentMonthKey}
                            key={key}
                            label={fmt.spanName(periodOf(key, ledger.firstDayOfMonth))}
                            onClick={() => pick(key)}
                            selected={selected}
                        >
                            {fmt.month(key)}
                        </GridItem>
                    );
                })}
            </div>
        </div>
    );
}

/** Newest first, from the earliest ledger year (or the shown one) to the current year (or the shown one). */
function yearsAround(ledger: Ledger, shown: string) {
    const startYear = Math.min(Number(earliestDayOf(ledger).slice(0, 4)), Number(shown));
    const endYear = Math.max(Number(periodKeyIn("year", ledger.today, ledger)), Number(shown));
    return Array.from({ length: endYear - startYear + 1 }, (_, index) => String(endYear - index));
}

function YearGrid({ onDone, span }: { onDone: () => void; span: Period }) {
    const { ledger, setFilters } = useDashboard();
    const years = yearsAround(ledger, span.key);
    const pick = (key: string) => {
        setFilters({ period: key });
        onDone();
    };
    return (
        <div className="grid w-64 grid-cols-3 gap-1">
            {years.map((year) => (
                <GridItem key={year} label={year} onClick={() => pick(year)} selected={year === span.key}>
                    {year}
                </GridItem>
            ))}
        </div>
    );
}

function WeekGrid({ onDone, span }: { onDone: () => void; span: Period }) {
    const { ledger, setFilters } = useDashboard();
    const { previous, next } = useIntlayer("dashboard-insights-bar");
    const fmt = useInsightsFormat(ledger);
    const [monthKey, setMonthKey] = useState(() => periodKeyOf(span.from, ledger.firstDayOfMonth));
    const earliest = earliestDayOf(ledger);
    const earliestWeekKey = periodKeyIn("week", earliest, ledger);
    const currentWeekKey = periodKeyIn("week", ledger.today, ledger);
    const earliestMonthKey = periodKeyOf(earliest, ledger.firstDayOfMonth);
    const currentMonthKey = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    const month = periodOf(monthKey, ledger.firstDayOfMonth);
    const weeks = [...new Set(daysFrom(month.from, month.to).map((day) => periodKeyIn("week", day, ledger)))];
    const pick = (key: string) => {
        setFilters({ period: key });
        onDone();
    };
    return (
        <div className="flex w-64 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-1">
                <Button
                    aria-label={previous.value}
                    className="size-7"
                    disabled={monthKey <= earliestMonthKey}
                    onClick={() => setMonthKey((key) => shiftPeriodKey(key, -1))}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowLeft01Icon} size={14} />
                </Button>
                <span className="text-app-label text-app-ink font-medium">{fmt.spanName(month)}</span>
                <Button
                    aria-label={next.value}
                    className="size-7"
                    disabled={monthKey >= currentMonthKey}
                    onClick={() => setMonthKey((key) => shiftPeriodKey(key, 1))}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowRight01Icon} size={14} />
                </Button>
            </div>
            <div className="grid grid-cols-2 gap-1">
                {weeks.map((key) => {
                    const label = fmt.spanName(periodOf(key, ledger.firstDayOfMonth));
                    return (
                        <GridItem
                            disabled={key < earliestWeekKey || key > currentWeekKey}
                            key={key}
                            label={label}
                            onClick={() => pick(key)}
                            selected={key === span.key}
                        >
                            <span className="truncate">{label}</span>
                        </GridItem>
                    );
                })}
            </div>
        </div>
    );
}

function PeriodPicker({ span }: { span: Period }) {
    const { filters } = useIntlayer("dashboard");
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const [open, setOpen] = useState(false);
    const kind = periodKindOf(span.key) ?? "month";
    // The trigger reads "Nov 2026" for a month and keeps the full range for weeks.
    const label = kind === "month" ? `${fmt.month(span.key)} ${span.key.slice(0, 4)}` : fmt.spanName(span);
    const done = () => setOpen(false);
    const gridKey = `${span.key}:${open ? "open" : "closed"}`;
    let grid: ReactNode;
    if (kind === "year") {
        grid = <YearGrid key={gridKey} onDone={done} span={span} />;
    } else if (kind === "week") {
        grid = <WeekGrid key={gridKey} onDone={done} span={span} />;
    } else {
        grid = <MonthGrid key={gridKey} onDone={done} span={span} />;
    }
    return (
        <Popover onOpenChange={setOpen} open={open}>
            <PopoverTrigger
                aria-label={`${filters.period.value}: ${label}`}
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
            <PopoverContent align="center" className="w-auto min-w-64 gap-0 p-2" sideOffset={6}>
                {grid}
            </PopoverContent>
        </Popover>
    );
}

function PeriodControls({ span }: { span: Period }) {
    const { previous, next } = useIntlayer("dashboard-insights-bar");
    const { atEnd, atStart, step } = usePeriodStep(span);
    return (
        <div className="flex min-w-0 items-center gap-0.5">
            <Button
                aria-label={previous.value}
                className="size-8"
                disabled={atStart}
                onClick={() => step(-1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
            </Button>
            <PeriodPicker span={span} />
            <Button
                aria-label={next.value}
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

/** Steps an Insights span and switches its week, month or year length. */
export function PeriodNavigation({ span }: { span: Period }) {
    return (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <KindSwitch span={span} />
            <PeriodControls span={span} />
        </div>
    );
}

/** The Year tab's selector: calendar years with previous and next stepping. */
export function YearNavigation() {
    const { filters, ledger, setFilters } = useDashboard();
    const { kinds, previous, next } = useIntlayer("dashboard-insights-bar");
    const kind = periodKindOf(filters.span.key);
    const yearKey = kind === "year" ? filters.span.key : filters.span.key.slice(0, 4);
    const currentYear = periodKeyIn("year", ledger.today, ledger);
    const earliest = earliestDayOf(ledger);
    const atEnd = yearKey >= currentYear;
    const atStart = periodOf(yearKey, ledger.firstDayOfMonth).from <= earliest;
    const options = yearsAround(ledger, yearKey).map((year) => ({ label: year, value: year }));
    const step = (by: number) => setFilters({ period: shiftPeriodKey(yearKey, by) });
    return (
        <div className="flex min-w-0 items-center gap-0.5">
            <Button
                aria-label={previous.value}
                className="size-8"
                disabled={atStart}
                onClick={() => step(-1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
            </Button>
            <Select
                items={options}
                onValueChange={(nextYear) => {
                    const picked = options.find((option) => option.value === nextYear);
                    if (picked) {
                        setFilters({ period: picked.value });
                    }
                }}
                value={yearKey}
            >
                <SelectTrigger aria-label={kinds.year.value} className={cn(CONTROL, "min-w-20")}>
                    <SelectValue placeholder={yearKey}>{yearKey}</SelectValue>
                </SelectTrigger>
                <SelectContent align="center">
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Button
                aria-label={next.value}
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
