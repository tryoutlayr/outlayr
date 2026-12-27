import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import ChevronLeftIcon from "@hugeicons/core-free-icons/ChevronLeftIcon";
import ChevronRightIcon from "@hugeicons/core-free-icons/ChevronRightIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useState, useRef } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { titled, useDateFormat, usePeriodTitle, useWeekLetters } from "@/components/dashboard/home/format";
import { categorySpend } from "@/components/dashboard/home/model";
import { earliestDay, useDashboard } from "@/components/dashboard/shell/dashboard";
import type { FilterPatch } from "@/components/dashboard/shell/filters";
import { periodKeysOf } from "@/components/dashboard/shell/period-keys";
import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupSeparator } from "@/components/ui/button-group";
import { monthGrid } from "@/components/ui/calendar";
import { Item, ItemGroup } from "@/components/ui/item";
import { highlightList } from "@/components/ui/popup-motion";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { periodTotal, startOfDay } from "@/lib/dashboard-series-ledger";
import {
    customKeyOf,
    isCustomKey,
    lastMonthIn,
    periodOf,
    presetKeyOf,
    rangeKeyOf,
    rangeKindOf,
    shiftPeriodKey,
} from "@/lib/dashboard-series-period";
import type { Period, RangeChoice, RangeKind } from "@/lib/dashboard-series-period";
import { daysBetween } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

const YEAR_LENGTH = 4;
const MONTHS_PER_PAGE = 6;
const WEEK = 7;

type End = "from" | "to";

type RangeTab = RangeKind | "month";

const RANGE_TABS: readonly RangeTab[] = ["month", "quarter", "year"];

const isRangeTab = (value: unknown): value is RangeTab => value === "month" || value === "quarter" || value === "year";

interface Draft {
    end: End;
    from: string;
    to: string;
}

type DateFormat = ReturnType<typeof useDateFormat>;

const ROW =
    "text-app-label text-app-ink -mx-2 min-h-11 w-[calc(100%+1rem)] flex-nowrap gap-2 rounded-app-sm border-0 px-2 py-2 cursor-pointer lg:min-h-8 lg:py-1.5";
const MONEY = "dash-figure text-app-label text-app-muted whitespace-nowrap";

function daySpanOf(from: string, to: string, date: DateFormat, withYear: boolean) {
    if (from === to) {
        return withYear ? date.full(from) : date.day(from);
    }
    const fromYear = from.slice(0, YEAR_LENGTH);
    const toYear = to.slice(0, YEAR_LENGTH);
    if (fromYear !== toYear) {
        return `${date.full(from)} - ${date.full(to)}`;
    }
    const suffix = withYear ? `, ${toYear}` : "";
    if (from.slice(0, 7) === to.slice(0, 7)) {
        return `${date.day(from)} - ${date.dayNumber(to)}${suffix}`;
    }
    return `${date.day(from)} - ${date.day(to)}${suffix}`;
}

function presetOf(choice: RangeChoice | null, periodKey: string, currentKey: string) {
    if (choice === null || choice === "quarter") {
        return "";
    }
    if (choice === "year") {
        return periodKey === currentKey ? "year" : "";
    }
    return isCustomKey(choice) ? "custom" : choice;
}

export function periodEndingAt(key: string, tab: RangeTab, firstDayOfMonth: number) {
    return periodOf(tab === "month" ? key : rangeKeyOf(key, tab), firstDayOfMonth);
}

export function rangeTitleFor(
    key: string,
    tab: RangeTab,
    firstDayOfMonth: number,
    date: Pick<DateFormat, "monthShort">,
    locale: string,
    title: (period: Period) => string
) {
    const period = periodEndingAt(key, tab, firstDayOfMonth);
    if (tab === "month" || firstDayOfMonth !== 1) {
        return title(period);
    }
    const from = period.from.slice(0, 7);
    const to = period.to.slice(0, 7);
    const fromYear = from.slice(0, YEAR_LENGTH);
    const toYear = to.slice(0, YEAR_LENGTH);
    const month = (monthKey: string) => titled(date.monthShort(monthKey).replace(".", ""), locale);
    return fromYear === toYear
        ? `${month(from)} - ${month(to)} ${fromYear}`
        : `${month(from)} ${fromYear} - ${month(to)} ${toYear}`;
}

const isWeekend = (column: number, firstWeekday: number) => {
    const weekday = (firstWeekday - 1 + column) % WEEK;
    return weekday === 0 || weekday === WEEK - 1;
};

function StepButtons({
    disabledNext,
    next,
    onNext,
    onPrevious,
    previous,
}: {
    disabledNext: boolean;
    next: string;
    onNext: () => void;
    onPrevious: () => void;
    previous: string;
}) {
    return (
        <ButtonGroup className="text-app-muted shrink-0 items-center">
            <Button
                aria-label={previous}
                className="text-app-muted hover:text-app-ink rounded-app-xs! size-7"
                onClick={onPrevious}
                size="icon-sm"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
            </Button>
            <ButtonGroupSeparator className="bg-app-rule my-1.5" />
            <Button
                aria-label={next}
                className="text-app-muted hover:text-app-ink rounded-app-xs! size-7"
                disabled={disabledNext}
                onClick={onNext}
                size="icon-sm"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} />
            </Button>
        </ButtonGroup>
    );
}

function rangeSpring(grid: HTMLElement, from: number, to: number) {
    const spring = createSpring({ from, to }, "settle", (frame) => {
        grid.style.setProperty("--range-from", String(frame.from));
        grid.style.setProperty("--range-to", String(frame.to));
    });
    spring.jump({ from, to });
    return spring;
}

function MonthGrid({
    draft,
    month,
    onPick,
}: {
    draft: Pick<Draft, "from" | "to">;
    month: string;
    onPick: (day: string) => void;
}) {
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const letters = useWeekLetters(ledger.firstWeekday);
    const { days, lead } = monthGrid(month, ledger.firstWeekday);
    const grid = useRef<HTMLDivElement>(null);
    const position = (day: string) => Math.max(0, Math.min(days.length, daysBetween(`${month}-01`, day) + 0.5));
    const from = position(draft.from);
    const to = position(draft.to);
    const band = useRef<ReturnType<typeof rangeSpring> | null>(null);
    useLayoutMirror([from, to], () => {
        if (grid.current) {
            if (band.current) {
                band.current.to({ from, to });
            } else {
                band.current = rangeSpring(grid.current, from, to);
            }
        }
    });
    useOnUnmount(() => band.current?.stop());
    const weekend = (column: number) => (isWeekend(column, ledger.firstWeekday) ? "bg-app-hover" : "");
    return (
        <div className="dash-figure text-app-label">
            <div className="grid grid-cols-7">
                {letters.map((letter, index) => (
                    <span
                        aria-hidden
                        className={`text-app-muted text-app-micro flex h-7 items-center justify-center ${weekend(index)}`}
                        key={`${letter}-${index}`}
                    >
                        {letter}
                    </span>
                ))}
            </div>
            <div className="grid grid-cols-7" ref={grid}>
                {lead.map((day, index) => (
                    <span
                        aria-hidden
                        className={`text-app-muted/50 flex h-8 items-center justify-center ${weekend(index)}`}
                        key={day}
                    >
                        {Number(day.slice(8))}
                    </span>
                ))}
                {days.map((day, index) => {
                    const edge = day === draft.from || day === draft.to;
                    const inside = draft.from < draft.to && day >= draft.from && day <= draft.to;
                    const off = day > ledger.today;
                    return (
                        <span
                            data-range-day=""
                            className={`relative flex h-8 items-center justify-center ${inside ? "" : weekend(lead.length + index)}`}
                            style={{ "--day": index }}
                            key={day}
                        >
                            <button
                                aria-current={day === ledger.today ? "date" : undefined}
                                aria-label={date.full(day)}
                                data-cursor=""
                                aria-pressed={edge}
                                className={`disabled:text-app-muted/40 relative flex size-8 items-center justify-center rounded-full ${edge ? "bg-app-tint text-(--color-app-on-tint)" : ""}`}
                                disabled={off}
                                onClick={() => onPick(day)}
                                type="button"
                            >
                                {Number(day.slice(8))}
                                {day === ledger.today ? (
                                    <span
                                        className={`absolute -bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full ${edge ? "bg-(--color-app-on-tint)" : "bg-app-tint"}`}
                                    />
                                ) : null}
                            </button>
                        </span>
                    );
                })}
            </div>
        </div>
    );
}

function CustomRange({
    apply,
    onBack,
    range,
}: {
    apply: (patch: FilterPatch) => void;
    onBack: () => void;
    range: Pick<Period, "from" | "to">;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard").filters;
    const date = useDateFormat();
    const { locale } = useLocale();
    const narrow = useViewport({ below: 40 });
    const [draft, setDraft] = useState<Draft>(() => ({
        end: "from",
        from: range.from < ledger.today ? range.from : ledger.today,
        to: range.to < ledger.today ? range.to : ledger.today,
    }));
    const pick = (day: string) => {
        setDraft(({ end, from, to }) => {
            if (end === "from") {
                return { end: "to", from: day, to: day > to ? day : to };
            }
            return day < from ? { end: "to", from: day, to: from } : { end: "to", from, to: day };
        });
    };
    const [month, setMonth] = useState(() => (draft.to || draft.from || ledger.today).slice(0, 7));
    const months = narrow ? [month] : [shiftPeriodKey(month, -1), month];
    const thisMonth = ledger.today.slice(0, 7);
    const count = daysBetween(draft.from, draft.to) + 1;
    const shiftMonth = (step: number) => setMonth((current) => shiftPeriodKey(current, step));
    const nextDisabled = month >= thisMonth;
    return (
        <div className="flex w-full flex-col">
            <div className="flex items-center gap-2">
                <Button
                    aria-label={copy.range.back.value}
                    className="text-app-ink rounded-app-xs! -ms-1 size-7"
                    onClick={onBack}
                    size="icon-sm"
                    variant="ghost"
                >
                    <HugeiconsIcon icon={ChevronLeftIcon} size={16} strokeWidth={2} />
                </Button>
                <span className="text-app-title text-app-ink shrink-0 font-semibold">{copy.range.custom}</span>
                <span className="dash-figure text-app-label text-app-muted ms-auto min-w-0 truncate">
                    {daySpanOf(draft.from, draft.to, date, true)}
                </span>
                <StepButtons
                    disabledNext={nextDisabled}
                    next={copy.range.nextMonth.value}
                    onNext={() => shiftMonth(1)}
                    onPrevious={() => shiftMonth(-1)}
                    previous={copy.range.previousMonth.value}
                />
            </div>
            <Separator className="bg-app-rule my-3" />
            <div ref={highlightList} data-buttons="" data-columns="7" className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                {months.map((shown, index) => {
                    const first = index === 0;
                    const last = index === months.length - 1;
                    return (
                        <div key={shown}>
                            <div className="relative flex h-8 items-center justify-center">
                                {first ? (
                                    <Button
                                        aria-label={copy.range.previousMonth.value}
                                        className="text-app-muted hover:text-app-ink rounded-app-xs! absolute start-0 -ms-1 size-7"
                                        onClick={() => shiftMonth(-1)}
                                        size="icon-sm"
                                        variant="ghost"
                                    >
                                        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
                                    </Button>
                                ) : null}
                                {last ? (
                                    <Button
                                        aria-label={copy.range.nextMonth.value}
                                        className="text-app-muted hover:text-app-ink rounded-app-xs! absolute end-0 -me-1 size-7"
                                        disabled={nextDisabled}
                                        onClick={() => shiftMonth(1)}
                                        size="icon-sm"
                                        variant="ghost"
                                    >
                                        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} />
                                    </Button>
                                ) : null}
                                <span className="dash-figure text-app-label text-app-ink font-medium">
                                    {titled(date.monthYear(shown), locale)}
                                </span>
                            </div>
                            <MonthGrid draft={draft} month={shown} onPick={pick} />
                        </div>
                    );
                })}
            </div>
            <Separator className="bg-app-rule my-3" />
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                <div className="flex items-end gap-4">
                    {(["from", "to"] as const).map((end) => {
                        const active = draft.end === end;
                        return (
                            <button
                                aria-pressed={active}
                                className="text-start"
                                key={end}
                                onClick={() => setDraft({ ...draft, end })}
                                type="button"
                            >
                                <span
                                    className={`text-app-caption block ${active ? "text-app-tint" : "text-app-muted"}`}
                                >
                                    {end === "from" ? copy.range.firstDay : copy.range.lastDay}
                                </span>
                                <span
                                    className={`dash-figure text-app-label text-app-ink mt-0.5 block whitespace-nowrap ${active ? "decoration-app-tint underline decoration-1 underline-offset-4" : ""}`}
                                >
                                    {date.full(draft[end])}
                                </span>
                            </button>
                        );
                    })}
                </div>
                <span className={`${MONEY} py-1.5`}>
                    {count === 1 ? copy.range.oneDay : copy.range.manyDays({ count: String(count) })}
                </span>
                <div className="ms-auto flex items-center gap-1.5">
                    <Button
                        className="h-8 px-2.5 max-lg:h-9"
                        onClick={() => apply({ period: null, range: null })}
                        variant="ghost"
                    >
                        {copy.clear}
                    </Button>
                    <Button
                        className="bg-app-tint hover:bg-app-tint h-8 px-2.5 text-(--color-app-on-tint) hover:text-(--color-app-on-tint) max-lg:h-9"
                        onClick={() => apply({ period: null, range: customKeyOf(draft.from, draft.to) })}
                    >
                        {copy.range.apply}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export function PeriodPicker({
    calendarYear = false,
    onDone,
    ranges = false,
}: {
    calendarYear?: boolean;
    onDone: () => void;
    ranges?: boolean;
}) {
    const { filters, ledger, setFilters } = useDashboard();
    const copy = useIntlayer("dashboard").filters;
    const { spent: spentLabel } = useIntlayer("dashboard-home").kpi;
    const { next, previous } = useIntlayer("dashboard-insights-bar");
    const date = useDateFormat();
    const { locale } = useLocale();
    const { money } = useDisplayFormat();
    const title = usePeriodTitle(ledger.firstDayOfMonth, "");
    const [editing, setEditing] = useState(false);
    const [shown, setShown] = useState(MONTHS_PER_PAGE);
    const apply = (patch: FilterPatch) => {
        setFilters(patch);
        onDone();
    };
    const tab: RangeTab | null = isCustomKey(filters.range.key) ? null : (rangeKindOf(filters.range.key) ?? "month");
    const activeTab: RangeTab = ranges ? (tab ?? "month") : "month";
    const rowRange = ranges && tab !== "month" ? tab : null;
    const pickTab = (value: RangeTab) => {
        if (value !== tab) {
            setFilters({ range: value === "month" ? null : value });
        }
    };
    const earliest = earliestDay(ledger);
    let rangeKey = filters.period.key;
    if (filters.choice === "quarter" || filters.choice === "year") {
        rangeKey = rangeKeyOf(filters.period.key, filters.choice);
    } else if (filters.choice !== null) {
        rangeKey = isCustomKey(filters.choice) ? filters.choice : presetKeyOf(filters.choice, ledger, earliest);
    }
    const moveRange = (step: number) => {
        const key = shiftPeriodKey(rangeKey, step);
        if (isCustomKey(key)) {
            setFilters({ period: null, range: key });
            return;
        }
        const shifted = lastMonthIn(periodOf(key, ledger.firstDayOfMonth), ledger.firstDayOfMonth);
        setFilters({ period: shifted >= filters.currentKey ? null : shifted });
    };
    const weekRange = periodOf(presetKeyOf("week", ledger, earliest), ledger.firstDayOfMonth);
    const last30Range = periodOf(presetKeyOf("30d", ledger, earliest), ledger.firstDayOfMonth);
    const yearKey = calendarYear ? filters.currentKey.slice(0, YEAR_LENGTH) : rangeKeyOf(filters.currentKey, "year");
    const yearRange = periodOf(yearKey, ledger.firstDayOfMonth);
    const presets: readonly { label: string; patch: FilterPatch; span: string; value: string }[] = [
        {
            label: copy.range.today.value,
            patch: { period: null, range: "today" },
            span: daySpanOf(ledger.today, ledger.today, date, false),
            value: "today",
        },
        {
            label: copy.range.thisWeek.value,
            patch: { period: null, range: "week" },
            span: daySpanOf(weekRange.from, weekRange.to, date, false),
            value: "week",
        },
        {
            label: copy.range.last30.value,
            patch: { period: null, range: "30d" },
            span: daySpanOf(last30Range.from, last30Range.to, date, false),
            value: "30d",
        },
        {
            label: copy.range.thisYear.value,
            patch: { period: null, range: "year" },
            span: daySpanOf(yearRange.from, yearRange.to, date, false),
            value: "year",
        },
        {
            label: copy.range.allTime.value,
            patch: { period: null, range: "all" },
            span: ledger.opening === null ? daySpanOf(earliest, ledger.today, date, false) : date.day(ledger.today),
            value: "all",
        },
    ];
    const activePreset = presetOf(filters.choice, filters.period.key, filters.currentKey);
    const scope = { accounts: filters.accounts };
    const spentOf = (period: Period) => {
        const { opening } = ledger;
        const from = startOfDay(ledger, period.from);
        // History totals cover accounts from `since`; a category split needs the rows, which start at the cutoff.
        if (filters.categories.length === 0) {
            return opening && from < (opening.history?.since ?? opening.cutoff)
                ? null
                : periodTotal(ledger, scope, period, false);
        }
        return opening && from < opening.cutoff ? null : categorySpend(ledger, period, scope, filters.categories).value;
    };
    const keys = periodKeysOf(ledger, filters.currentKey);
    const more = keys.length > shown;
    const visible = keys.slice(0, shown);
    const spanRange = filters.choice === "all" ? { from: earliest, to: ledger.today } : filters.range;
    const customOn = activePreset === "custom";
    const customRow = (
        <Item
            data-cursor={customOn ? "on" : ""}
            aria-pressed={customOn}
            className={`${ROW} ${customOn ? "text-app-tint" : ""}`}
            onClick={() => setEditing(true)}
            render={<button aria-label={copy.range.custom.value} type="button" />}
        >
            <span className="min-w-0 truncate">{copy.range.custom}</span>
            <HugeiconsIcon
                className={cn("ms-auto shrink-0", customOn ? "text-app-tint" : "text-app-ink")}
                icon={customOn ? Tick02Icon : ChevronRightIcon}
                size={16}
                strokeWidth={2}
            />
        </Item>
    );
    return (
        <div
            className={cn(
                "flex min-h-0 w-full flex-col overflow-y-auto overscroll-contain p-4 max-lg:pb-[max(1rem,env(safe-area-inset-bottom))]",
                editing ? "lg:w-[600px]" : "lg:w-[370px]"
            )}
        >
            <div
                ref={editing ? undefined : highlightList}
                data-buttons=""
                className="flex flex-col"
                data-motion="dissolve"
                key={editing ? "custom" : "list"}
            >
                {editing ? (
                    <CustomRange apply={apply} onBack={() => setEditing(false)} range={spanRange} />
                ) : (
                    <>
                        <div className="flex items-center justify-between gap-3">
                            <span className="dash-figure text-app-body text-app-ink font-semibold">
                                {daySpanOf(spanRange.from, spanRange.to, date, true)}
                            </span>
                            <StepButtons
                                disabledNext={spanRange.to >= ledger.today}
                                next={next.value}
                                onNext={() => moveRange(1)}
                                onPrevious={() => moveRange(-1)}
                                previous={previous.value}
                            />
                        </div>
                        <Separator className="bg-app-rule my-2" />
                        <ItemGroup className="gap-0">
                            {presets.map((preset) => {
                                const on = activePreset === preset.value;
                                return (
                                    <Item
                                        data-cursor={on ? "on" : ""}
                                        aria-pressed={on}
                                        className={`${ROW} ${on ? "text-app-tint" : ""}`}
                                        key={preset.value}
                                        onClick={() => apply(preset.patch)}
                                        render={<button aria-label={`${preset.label}, ${preset.span}`} type="button" />}
                                    >
                                        <span className="min-w-0 truncate">{preset.label}</span>
                                        <span className={cn(MONEY, "ms-auto", on && "text-app-tint")}>
                                            {preset.span}
                                        </span>
                                        <HugeiconsIcon
                                            className={`shrink-0 ${on ? "text-app-tint" : "invisible"}`}
                                            icon={Tick02Icon}
                                            size={16}
                                            strokeWidth={2}
                                        />
                                    </Item>
                                );
                            })}
                            {customRow}
                        </ItemGroup>
                        <Separator className="bg-app-rule my-2" />
                        {ranges ? (
                            <Tabs
                                className="gap-0"
                                onValueChange={(value) => isRangeTab(value) && pickTab(value)}
                                value={tab}
                            >
                                <div className="text-app-label text-app-ink flex items-center justify-between py-1 pe-6 font-normal">
                                    <TabsList
                                        aria-label={copy.period.value}
                                        className="h-auto gap-4 rounded-none bg-transparent p-0"
                                        indicatorClassName="bg-app-ink"
                                        variant="line"
                                    >
                                        {RANGE_TABS.map((each) => (
                                            <TabsTrigger
                                                className="text-app-label text-app-muted data-active:text-app-ink h-auto rounded-none border-0 bg-transparent px-0 py-1 font-medium shadow-none"
                                                key={each}
                                                value={each}
                                            >
                                                {copy[each]}
                                            </TabsTrigger>
                                        ))}
                                    </TabsList>
                                    <span>{spentLabel}</span>
                                </div>
                            </Tabs>
                        ) : (
                            <div className="text-app-label text-app-ink flex items-center justify-between py-1 pe-6 font-normal">
                                <span>{copy.month}</span>
                                <span>{spentLabel}</span>
                            </div>
                        )}
                        <div data-motion="dissolve" key={activeTab}>
                            <ItemGroup className="gap-0">
                                {visible.map((key) => {
                                    const period = periodEndingAt(key, activeTab, ledger.firstDayOfMonth);
                                    const value = spentOf(period);
                                    const spent = value === null ? null : money(value, ledger.currency);
                                    const label = rangeTitleFor(
                                        key,
                                        activeTab,
                                        ledger.firstDayOfMonth,
                                        date,
                                        locale,
                                        title
                                    );
                                    const on = ranges
                                        ? !isCustomKey(filters.range.key) && filters.period.key === key
                                        : filters.choice === null && filters.period.key === key;
                                    return (
                                        <Item
                                            data-cursor={on ? "on" : ""}
                                            aria-pressed={on}
                                            className={`${ROW} ${on ? "text-app-tint" : ""}`}
                                            key={key}
                                            onClick={() =>
                                                apply({
                                                    period: key === filters.currentKey ? null : key,
                                                    range: rowRange,
                                                })
                                            }
                                            render={
                                                <button
                                                    aria-label={
                                                        spent === null
                                                            ? label
                                                            : `${label}, ${spentLabel.value} ${spent}`
                                                    }
                                                    type="button"
                                                />
                                            }
                                        >
                                            <span className="dash-figure min-w-0 truncate">{label}</span>
                                            <span className={cn(MONEY, "ms-auto", on && "text-app-tint")}>{spent}</span>
                                            <HugeiconsIcon
                                                className={`shrink-0 ${on ? "text-app-tint" : "invisible"}`}
                                                icon={Tick02Icon}
                                                size={16}
                                                strokeWidth={2}
                                            />
                                        </Item>
                                    );
                                })}
                            </ItemGroup>
                        </div>
                        {more ? (
                            <>
                                <Separator className="bg-app-rule my-2" />
                                <Item
                                    data-cursor=""
                                    className={`${ROW} text-app-tint hover:text-app-tint justify-between`}
                                    onClick={() => setShown((count) => count + MONTHS_PER_PAGE)}
                                    render={<button aria-label={copy.more.value} type="button" />}
                                >
                                    <span>{copy.more}</span>
                                    <HugeiconsIcon
                                        className="text-app-tint shrink-0"
                                        icon={ChevronDownIcon}
                                        size={16}
                                        strokeWidth={2}
                                    />
                                </Item>
                            </>
                        ) : null}
                    </>
                )}
            </div>
        </div>
    );
}
