import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { ChartHighlight, ChartSpan } from "@/components/ui/chart-motion";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import { useInsightsFormat } from "../format";
import { useCategoryColors } from "../shell/colors";
import { HeadlineFigure } from "../shell/headline";
import { useDocked } from "../use-wide";
import { capOf, dotDiameter } from "./days";
import type { Daybook, DayCell } from "./days";
import { useCategoryLabel, useDaybookFormat, useShortAmount } from "./format";

const YEAR_DOT_MAX = 42;
const DOT_MAX = 58;
const DOCKED_MAX = 30;
const PHONE_MAX = 19;

const dotLimits = (phone: boolean, compact: boolean, peak: number) => {
    if (phone) {
        return { max: PHONE_MAX, min: 4 };
    }
    if (compact) {
        return { max: DOCKED_MAX, min: 5 };
    }
    return { max: peak, min: 7 };
};

const rovingKey = (
    keys: readonly string[],
    selected: string | null,
    focusKey: string | null,
    todayKey: string | undefined
) => {
    if (selected !== null && keys.includes(selected)) {
        return selected;
    }
    if (focusKey !== null && keys.includes(focusKey)) {
        return focusKey;
    }
    return todayKey ?? keys[0] ?? null;
};

const blanks = (count: number, prefix: string, className: string) =>
    Array.from({ length: count }, (_, index) => (
        <div className={cn("border-app-rule border-t border-r", className)} key={`${prefix}-${index}`} />
    ));

function Dot({ className, color, size }: { className?: string; color: string; size: number }) {
    if (size <= 0) {
        return null;
    }
    return (
        <ChartSpan
            aria-hidden
            className={cn("inline-block aspect-square shrink-0 rounded-full", className)}
            style={{ background: color }}
            unit="px"
            value={size}
        />
    );
}

function cellLabel(date: string, amount: string | null, category: string, noSpend: string) {
    if (amount === null) {
        return `${date}, ${noSpend}`;
    }
    if (category === "") {
        return `${date}, ${amount}`;
    }
    return `${date}, ${amount}, ${category}`;
}

export interface CalendarProps {
    book: Daybook;
    onSelect: (key: string) => void;
    selected: string | null;
    summary?: string | null;
}

function YearCalendar({ book, onSelect, selected }: CalendarProps & { book: Extract<Daybook, { kind: "year" }> }) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").calendar;
    const fmt = useInsightsFormat(ledger);
    const dayFmt = useDaybookFormat();
    const categoryName = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const phone = useViewport({ below: 48 });
    const docked = useDocked();
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const compact = docked && selected !== null;
    const { max, min } = dotLimits(phone, compact, YEAR_DOT_MAX);
    const cap = capOf(book.months.map((month) => month.spent));
    const active = book.months.filter((month) => !month.future);
    const keys = active.map((month) => month.key);
    const todayKey = book.months.find(
        (month) => month.period.from <= ledger.today && ledger.today <= month.period.to
    )?.key;
    const roving = rovingKey(keys, selected, focusKey, todayKey);
    const columns = phone ? 2 : 4;

    const focus = (root: HTMLElement, key: string | undefined) => {
        if (key === undefined) {
            return;
        }
        setFocusKey(key);
        root.querySelector<HTMLElement>(`[data-daybook-key="${key}"]`)?.focus();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        const key = target?.dataset.daybookKey;
        if (key === undefined) {
            return;
        }
        const index = keys.indexOf(key);
        if (index === -1) {
            return;
        }
        let next = index;
        switch (event.key) {
            case "ArrowLeft": {
                next = index - 1;
                break;
            }
            case "ArrowRight": {
                next = index + 1;
                break;
            }
            case "ArrowUp": {
                next = index - columns;
                break;
            }
            case "ArrowDown": {
                next = index + columns;
                break;
            }
            default: {
                return;
            }
        }
        event.preventDefault();
        focus(
            event.currentTarget.parentElement ?? event.currentTarget,
            keys[Math.min(Math.max(next, 0), keys.length - 1)]
        );
    };

    const selectedMonth = book.months.find((month) => month.key === selected) ?? null;
    let monthTransactions: ReturnType<typeof transactionsSearchOf> | null = null;
    if (selectedMonth !== null) {
        monthTransactions = transactionsSearchOf({
            accounts: filters.accounts,
            ...spanLinkOf(selectedMonth.period, ledger.today),
            type: "expenses",
        });
    }

    return (
        <>
            <div className="border-app-rule relative grid grid-cols-2 border-b border-l md:grid-cols-4">
                <ChartHighlight active={selected} className="border-app-ink z-10 border" />
                {book.months.map((month, index) => {
                    const monthName = dayFmt.monthShort(month.key);
                    const monthYear = dayFmt.monthYear(month.key);
                    const row = Math.floor(index / columns);
                    const delay = `${Math.min(row * 16, 80)}ms`;
                    if (month.future) {
                        return (
                            <div
                                aria-disabled="true"
                                className="border-app-rule text-muted-foreground flex min-h-[120px] flex-col border-t border-r p-4 opacity-60 md:min-h-[140px] md:p-5"
                                data-daybook="cell"
                                key={month.key}
                                style={{ animationDelay: delay }}
                            >
                                <span className="text-app-title font-semibold">{monthName}</span>
                                <span className="text-app-label mt-2">{copy.upcoming}</span>
                            </div>
                        );
                    }
                    const category = categoryName(month.topCategoryId);
                    const spent = month.entries.length > 0 && month.spent !== 0;
                    let size = 0;
                    if (spent && month.spent > 0 && month.topCategoryId !== null) {
                        size = dotDiameter(month.spent, cap, max, min);
                    }
                    const on = selected === month.key;
                    const label = cellLabel(
                        monthYear,
                        spent ? fmt.amount(month.spent) : null,
                        category,
                        copy.noSpend.value
                    );
                    return (
                        <button
                            aria-label={label}
                            aria-pressed={on}
                            data-chart-active={on ? "" : undefined}
                            className={cn(
                                "border-app-rule relative min-h-[120px] border-t border-r p-4 text-left transition-colors outline-none md:min-h-[140px] md:p-5",
                                "focus-visible:outline-app-tint focus-visible:outline-2 focus-visible:outline-offset-[-2px]",
                                on ? "bg-app-group" : "hover:bg-app-hover"
                            )}
                            data-daybook="cell"
                            data-daybook-key={month.key}
                            data-inspected={on ? "" : undefined}
                            key={month.key}
                            onClick={() => {
                                setFocusKey(month.key);
                                onSelect(month.key);
                            }}
                            onKeyDown={onKeyDown}
                            style={{ animationDelay: delay }}
                            tabIndex={roving === month.key ? 0 : -1}
                            type="button"
                        >
                            <span className="flex items-baseline justify-between gap-2">
                                <span className="text-app-title font-semibold">{monthName}</span>
                                {spent ? (
                                    <span className="text-app-label font-mono font-medium whitespace-nowrap tabular-nums">
                                        {fmt.amount(month.spent)}
                                    </span>
                                ) : null}
                            </span>
                            <span className="mt-5 flex min-w-0 items-center gap-2 md:mt-6">
                                {spent && month.topCategoryId !== null ? (
                                    <>
                                        <Dot color={categoryColor(month.topCategoryId)} size={size} />
                                        <span className="text-muted-foreground text-app-label min-w-0 truncate">
                                            {category} ·{" "}
                                            <span className="font-mono tabular-nums">
                                                {fmt.amount(month.topCategoryAmount)}
                                            </span>
                                        </span>
                                    </>
                                ) : (
                                    <span className="text-muted-foreground text-app-label">{copy.noSpend}</span>
                                )}
                            </span>
                        </button>
                    );
                })}
            </div>
            {selectedMonth === null || monthTransactions === null ? null : (
                <div className="flex min-h-[54px] items-center justify-between gap-3">
                    <h3 className="text-app-title font-semibold">{dayFmt.monthYear(selectedMonth.key)}</h3>
                    <Button
                        className="h-8"
                        nativeButton={false}
                        render={
                            <Link
                                search={monthTransactions}
                                to="/transactions"
                                viewTransition={viewTransition("push-left")}
                            />
                        }
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {copy.viewEntries}
                    </Button>
                </div>
            )}
        </>
    );
}

function DaySummary({
    book,
    cell,
    pinned,
}: {
    book: Extract<Daybook, { kind: "month" | "week" }>;
    cell: DayCell;
    pinned: boolean;
}) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview");
    const fmt = useInsightsFormat(ledger);
    const dayFmt = useDaybookFormat();
    const shortAmount = useShortAmount();
    const categoryName = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const phone = useViewport({ below: 48 });
    const category = categoryName(cell.topCategoryId);
    const [top] = cell.entries;
    const merchant = top?.note.trim() ?? "";
    const hasSpend = cell.entries.length > 0 && cell.spent !== 0;
    let detail = category;
    if (
        category !== "" &&
        merchant !== "" &&
        merchant.toLocaleLowerCase() !== category.toLocaleLowerCase() &&
        cell.entryCount === 1
    ) {
        detail = `${category} · ${merchant}`;
    } else if (category !== "" && cell.entryCount > 0) {
        const entries =
            cell.entryCount === 1
                ? copy.headline.entryOne({ count: String(cell.entryCount) }).value
                : copy.headline.entryMany({ count: String(cell.entryCount) }).value;
        detail = `${category} · ${entries}`;
    } else if (category === "") {
        detail = copy.calendar.noSpend.value;
    }
    const spentThrough = book.cumulative.get(cell.day) ?? 0;
    const date = fmt.date(cell.day);
    const transactions = transactionsSearchOf({
        accounts: filters.accounts,
        ...spanLinkOf({ days: 1, from: cell.day, key: cell.day, to: cell.day }, ledger.today),
        type: "expenses",
    });
    const fullRow = (className?: string) => (
        <div
            className={cn(
                "text-app-label flex h-full min-w-0 items-center justify-between gap-x-3 gap-y-1 px-4 py-2",
                className
            )}
        >
            <span className="flex min-w-0 items-center gap-2.5">
                <b className="font-semibold whitespace-nowrap">{date}</b>
                <span className="text-muted-foreground truncate">{detail}</span>
                <span className="font-mono font-medium whitespace-nowrap tabular-nums">{fmt.amount(cell.spent)}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
                <span className="text-muted-foreground whitespace-nowrap">{copy.calendar.spentToDate}</span>
                <span className="font-mono whitespace-nowrap tabular-nums">{fmt.amount(spentThrough)}</span>
                <Button
                    className="text-app-label h-7 px-2 font-normal"
                    nativeButton={false}
                    render={
                        <Link search={transactions} to="/transactions" viewTransition={viewTransition("push-left")} />
                    }
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {copy.calendar.viewEntriesArrow}
                </Button>
            </span>
        </div>
    );
    let content: ReactNode;
    if (phone) {
        content = (
            <div className="text-app-label flex h-full min-w-0 items-center justify-center gap-2 px-2">
                {hasSpend && cell.topCategoryId !== null ? (
                    <Dot color={categoryColor(cell.topCategoryId)} size={8} />
                ) : null}
                <span className="min-w-0 truncate">
                    {hasSpend && category !== "" ? category : copy.calendar.noSpend.value}
                </span>
                {hasSpend ? (
                    <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                        {shortAmount(cell.spent)}
                    </span>
                ) : null}
            </div>
        );
    } else if (pinned) {
        content = (
            <>
                {fullRow("hidden @min-[57rem]:flex")}
                <div className="text-app-label flex h-full min-w-0 items-center justify-between gap-3 px-4 py-2 @min-[57rem]:hidden">
                    <span className="flex min-w-0 items-center gap-2.5">
                        <b className="font-semibold whitespace-nowrap">{date}</b>
                        <span className="text-muted-foreground truncate">{detail}</span>
                        <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                            {fmt.amount(cell.spent)}
                        </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap">
                        <HeadlineFigure>{fmt.amount(spentThrough)}</HeadlineFigure> {copy.calendar.toDate.value}
                    </span>
                </div>
            </>
        );
    } else {
        content = fullRow();
    }
    return (
        <>
            {content}
            <span className="sr-only">{dayFmt.longDay(cell.day)}</span>
        </>
    );
}

function DayCalendar({
    book,
    onSelect,
    selected,
    summary,
}: CalendarProps & { book: Extract<Daybook, { kind: "month" | "week" }> }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").calendar;
    const fmt = useInsightsFormat(ledger);
    const dayFmt = useDaybookFormat();
    const shortAmount = useShortAmount();
    const categoryName = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const phone = useViewport({ below: 48 });
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const cap = capOf(book.days.map((day) => day.spent));
    const enabled = book.days.filter((day) => !day.future);
    const keys = enabled.map((day) => day.day);
    const todayKey = book.days.find((day) => day.today)?.day;
    const roving = rovingKey(keys, selected, focusKey, todayKey);
    const letters = dayFmt.weekLetters(ledger.firstWeekday, phone);
    const summaryKey = summary === undefined ? selected : summary;
    const summaryCell = book.days.find((day) => day.day === summaryKey) ?? null;
    const pinSummary = summaryCell !== null && book.trailing >= 4;
    const belowSummary = summaryCell !== null && !pinSummary;
    const blankClass = phone ? "h-[54px]" : "h-[86px] @max-[57rem]:h-[76px]";

    const focus = (root: HTMLElement, key: string | undefined) => {
        if (key === undefined) {
            return;
        }
        setFocusKey(key);
        root.querySelector<HTMLElement>(`[data-daybook-key="${key}"]`)?.focus();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        const key = target?.dataset.daybookKey;
        if (key === undefined) {
            return;
        }
        const index = keys.indexOf(key);
        if (index === -1) {
            return;
        }
        let next = index;
        switch (event.key) {
            case "ArrowLeft": {
                next = index - 1;
                break;
            }
            case "ArrowRight": {
                next = index + 1;
                break;
            }
            case "ArrowUp": {
                if (book.kind !== "month") {
                    return;
                }
                next = index - 7;
                break;
            }
            case "ArrowDown": {
                if (book.kind !== "month") {
                    return;
                }
                next = index + 7;
                break;
            }
            default: {
                return;
            }
        }
        event.preventDefault();
        focus(
            event.currentTarget.parentElement ?? event.currentTarget,
            keys[Math.min(Math.max(next, 0), keys.length - 1)]
        );
    };

    const renderDay = (cell: DayCell, index: number) => {
        const hasAmount = cell.entries.length > 0 && cell.spent !== 0;
        const category = categoryName(cell.topCategoryId);
        const dateNumber = String(Number(cell.day.slice(8)));
        const row = Math.floor((book.leading + index) / 7);
        const delay = `${Math.min(row * 16, 80)}ms`;
        if (cell.future) {
            return (
                <div
                    aria-disabled="true"
                    className={cn(
                        "border-app-rule text-muted-foreground relative border-t border-r p-0 opacity-40",
                        blankClass
                    )}
                    data-daybook="cell"
                    key={cell.day}
                    style={{ animationDelay: delay }}
                >
                    <span className="text-app-caption absolute top-1.5 left-2 font-mono tabular-nums">
                        {dateNumber}
                    </span>
                </div>
            );
        }
        const color = cell.topCategoryId === null ? "" : categoryColor(cell.topCategoryId);
        const wideSize =
            hasAmount && cell.spent > 0 && cell.topCategoryId !== null ? dotDiameter(cell.spent, cap, DOT_MAX, 7) : 0;
        const compactSize =
            hasAmount && cell.spent > 0 && cell.topCategoryId !== null
                ? dotDiameter(cell.spent, cap, DOCKED_MAX, 5)
                : 0;
        const phoneSize =
            hasAmount && cell.spent > 0 && cell.topCategoryId !== null ? dotDiameter(cell.spent, cap, PHONE_MAX, 4) : 0;
        const on = summaryKey === cell.day;
        const dateClass = cn(
            "text-muted-foreground text-app-caption font-mono tabular-nums",
            cell.today && "text-app-ink underline underline-offset-2"
        );
        const label = cellLabel(
            dayFmt.longDay(cell.day),
            hasAmount ? fmt.amount(cell.spent) : null,
            category,
            copy.noSpend.value
        );
        return (
            <button
                aria-label={label}
                aria-pressed={on}
                data-chart-active={on ? "" : undefined}
                className={cn(
                    "border-app-rule relative min-w-0 border-t border-r p-0 text-left transition-colors outline-none",
                    blankClass,
                    "focus-visible:outline-app-tint focus-visible:outline-2 focus-visible:outline-offset-[-2px]",
                    on ? "bg-app-group" : "hover:bg-app-hover"
                )}
                data-daybook="cell"
                data-daybook-key={cell.day}
                data-inspected={selected === cell.day ? "" : undefined}
                key={cell.day}
                onClick={() => {
                    setFocusKey(cell.day);
                    onSelect(cell.day);
                }}
                onKeyDown={onKeyDown}
                style={{ animationDelay: delay }}
                tabIndex={roving === cell.day ? 0 : -1}
                type="button"
            >
                {phone ? (
                    <span className="flex h-full flex-col px-1 pt-0.5">
                        <span className="flex h-[21px] shrink-0 items-center justify-between gap-0.5">
                            <span className={dateClass}>{dateNumber}</span>
                            {cell.topCategoryId !== null && phoneSize > 0 ? (
                                <Dot color={color} size={phoneSize} />
                            ) : null}
                        </span>
                        <span className="flex min-h-0 flex-1 items-center justify-center">
                            {hasAmount ? (
                                <span className="text-app-caption block text-center font-mono leading-none font-medium whitespace-nowrap tabular-nums">
                                    {shortAmount(cell.spent)}
                                </span>
                            ) : (
                                <span className="text-muted-foreground text-app-caption block text-center leading-none">
                                    {copy.noSpend}
                                </span>
                            )}
                        </span>
                    </span>
                ) : (
                    <>
                        <span className="hidden h-full @min-[57rem]:block">
                            <span className={cn("absolute top-1.5 left-2", dateClass)}>{dateNumber}</span>
                            <span className="absolute right-2 bottom-2 left-2.5 flex h-14 items-center justify-between gap-1.5">
                                {cell.topCategoryId !== null && wideSize > 0 ? (
                                    <Dot className="min-w-0 shrink" color={color} size={wideSize} />
                                ) : null}
                                <span className="max-w-full min-w-0 shrink-0 self-end pb-0.5 text-right">
                                    {hasAmount ? (
                                        <>
                                            <span className="text-app-label block font-mono font-medium whitespace-nowrap tabular-nums">
                                                {fmt.amount(cell.spent)}
                                            </span>
                                            {category === "" ? null : (
                                                <span className="text-muted-foreground text-app-caption block truncate">
                                                    {category}
                                                </span>
                                            )}
                                        </>
                                    ) : (
                                        <span className="text-muted-foreground text-app-label whitespace-nowrap">
                                            {copy.noSpend}
                                        </span>
                                    )}
                                </span>
                            </span>
                        </span>
                        <span className="hidden h-full @max-[57rem]:block">
                            <span className={cn("absolute top-1.5 left-2", dateClass)}>{dateNumber}</span>
                            <span className="absolute right-2 bottom-1.5 left-2 flex items-end justify-between gap-1.5">
                                <span className="flex h-8 shrink-0 items-center">
                                    {cell.topCategoryId !== null && compactSize > 0 ? (
                                        <Dot color={color} size={compactSize} />
                                    ) : null}
                                </span>
                                <span className="min-w-0 flex-1 text-right">
                                    {hasAmount ? (
                                        <>
                                            <span className="text-app-label block font-mono font-medium whitespace-nowrap tabular-nums">
                                                {fmt.amount(cell.spent)}
                                            </span>
                                            {category === "" ? null : (
                                                <span className="text-muted-foreground text-app-caption @max-[40rem]:text-app-micro block truncate @max-[40rem]:tracking-tight">
                                                    {category}
                                                </span>
                                            )}
                                        </>
                                    ) : (
                                        <span className="text-muted-foreground text-app-caption block whitespace-nowrap">
                                            {copy.noSpend}
                                        </span>
                                    )}
                                </span>
                            </span>
                        </span>
                    </>
                )}
            </button>
        );
    };

    return (
        <div className="border-app-rule @container min-w-0 border-b border-l" key={`${book.period.key}:${book.kind}`}>
            <div className="relative grid min-w-0 grid-cols-[repeat(7,minmax(0,1fr))]">
                <ChartHighlight active={selected} className="border-app-ink z-10 border" />
                {letters.map((letter, index) => (
                    <div
                        className="text-muted-foreground text-app-caption py-1.5 text-center"
                        key={`${letter}-${index}`}
                    >
                        {letter}
                    </div>
                ))}
                {blanks(book.leading, "lead", blankClass)}
                {book.days.map((day, index) => renderDay(day, index))}
                {pinSummary && summaryCell !== null ? (
                    <div
                        className="border-app-rule min-w-0 border-t border-r"
                        style={{ gridColumn: `span ${book.trailing}` }}
                    >
                        <DaySummary book={book} cell={summaryCell} pinned />
                    </div>
                ) : (
                    blanks(book.trailing, "trail", blankClass)
                )}
            </div>
            {belowSummary && summaryCell !== null ? (
                <div className="border-app-rule min-w-0 border-t">
                    <DaySummary book={book} cell={summaryCell} pinned={false} />
                </div>
            ) : null}
        </div>
    );
}

export function Calendar({ book, onSelect, selected, summary }: CalendarProps) {
    return book.kind === "year" ? (
        <YearCalendar book={book} onSelect={onSelect} selected={selected} />
    ) : (
        <DayCalendar book={book} onSelect={onSelect} selected={selected} summary={summary} />
    );
}
