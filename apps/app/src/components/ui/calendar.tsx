import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { Calendar, CalendarDay, CalendarGrid } from "@ui-sdk/react/calendar";
import type { CalendarController } from "@ui-sdk/react/calendar";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { titled, useDateFormat, useWeekLetters } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { highlightList } from "@/components/ui/popup-motion";
import { shiftPeriodKey } from "@/lib/dashboard-series-period";
import { addDays } from "@/lib/ledger";
import { cn } from "@/lib/utils";

const WEEK = 7;
const MONTHS = 12;

const daysInMonthKey = (month: string) => {
    const [year = 0, number = 1] = month.split("-").map(Number);
    const cursor = new Date(0);
    cursor.setUTCFullYear(year, number, 0);
    return cursor.getUTCDate();
};

export function monthGrid(month: string, firstWeekday: number) {
    const first = `${month}-01`;
    const count = daysInMonthKey(month);
    const lead = (new Date(wallNoon(first)).getUTCDay() - firstWeekday + WEEK + 1) % WEEK;
    return {
        days: Array.from({ length: count }, (_, index) => addDays(first, index)),
        lead: Array.from({ length: lead }, (_, index) => addDays(first, index - lead)),
    };
}

/** What a filled choice wears, and keeps when the system picks the colors. */
export const CHOSEN =
    "bg-app-tint text-(--color-app-on-tint) focus-visible:outline-(--color-app-on-tint) focus-visible:-outline-offset-4 forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:forced-color-adjust-none";

/** One day of a month grid, by the parts it plays there. */
export const dayClass = ({ chosen, outside, today }: { chosen?: boolean; outside?: boolean; today?: boolean }) =>
    cn(
        "rounded-app-sm disabled:text-app-muted relative flex h-8 items-center justify-center tabular-nums disabled:line-through",
        outside && "text-app-muted font-app-mono text-app-caption italic",
        today && "font-semibold not-focus-visible:outline not-focus-visible:-outline-offset-2",
        chosen && cn(CHOSEN, "font-semibold")
    );

export function SingleCalendar({
    controller,
    footer,
    max,
    min,
    month,
    onMonth,
    onPick,
    value,
}: {
    controller?: CalendarController;
    footer?: ReactNode;
    max?: string;
    min?: string;
    month: string;
    onMonth: (month: string) => void;
    onPick: (day: string) => void;
    value: string | null;
}) {
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const copy = useIntlayer("dashboard").filters.range;
    const { locale } = useLocale();
    const letters = useWeekLetters(ledger.firstWeekday);
    const [view, setView] = useState<"day" | "month">("day");
    const monthNames = Array.from({ length: MONTHS }, (_, index) =>
        new Intl.DateTimeFormat(LANGUAGES[locale].date, { month: "short", timeZone: "UTC" })
            .format(wallNoon(`${month.slice(0, 4)}-${String(index + 1).padStart(2, "0")}-15`))
            .replace(".", "")
    );
    return (
        <Calendar
            className="w-68 px-3 pt-2.5 pb-3"
            controller={controller}
            // A press on the selected day picks it again here, and the kit reports that press only as a clear.
            deselectable
            locale={LANGUAGES[locale].date}
            max={max}
            min={min}
            month={month}
            onMonthChange={onMonth}
            onValueChange={(next) => {
                const day = Array.isArray(next) ? null : (next ?? value);
                if (day !== null) {
                    onPick(day);
                }
            }}
            showOutsideDays
            today={ledger.today}
            value={value}
            weekStartsOn={ledger.firstWeekday - 1}
        >
            <div className="flex h-8 items-center justify-between">
                <button
                    className="rounded-app-sm text-app-label hover:bg-app-hover inline-flex h-7 items-center gap-1 px-1.5 font-medium"
                    onClick={() => setView(view === "day" ? "month" : "day")}
                    type="button"
                >
                    {titled(date.monthYear(month), locale)}
                    <HugeiconsIcon icon={ArrowDown01Icon} size={12} />
                </button>
                <div className="flex gap-0.5">
                    <Button
                        aria-label={view === "month" ? copy.previousYear.value : copy.previousMonth.value}
                        className="size-7"
                        look="panel"
                        onClick={() => onMonth(shiftPeriodKey(month, view === "month" ? -MONTHS : -1))}
                        size="icon-sm"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
                    </Button>
                    <Button
                        aria-label={view === "month" ? copy.nextYear.value : copy.nextMonth.value}
                        className="size-7"
                        look="panel"
                        onClick={() => onMonth(shiftPeriodKey(month, view === "month" ? MONTHS : 1))}
                        size="icon-sm"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} />
                    </Button>
                </div>
            </div>
            {view === "month" ? (
                <div ref={highlightList} data-buttons="" data-columns="3" className="mt-1 grid grid-cols-3 gap-1">
                    {monthNames.map((name, index) => {
                        const key = `${month.slice(0, 4)}-${String(index + 1).padStart(2, "0")}`;
                        const picked = key === month;
                        return (
                            <button
                                className={`rounded-app-sm text-app-label h-10 ${picked ? CHOSEN : ""}`}
                                data-cursor=""
                                key={key}
                                onClick={() => {
                                    onMonth(key);
                                    setView("day");
                                }}
                                type="button"
                            >
                                {name}
                            </button>
                        );
                    })}
                </div>
            ) : (
                <div className="dash-figure text-app-label mt-1">
                    <div aria-hidden className="grid grid-cols-7">
                        {letters.map((letter, index) => (
                            <span
                                className="text-app-muted text-app-caption flex h-6 items-center justify-center font-medium"
                                key={`${letter}-${index}`}
                            >
                                {letter}
                            </span>
                        ))}
                    </div>
                    <CalendarGrid
                        className="grid grid-cols-7"
                        data-buttons="native"
                        data-columns="7"
                        ref={highlightList}
                        render={<div />}
                    >
                        {(grid) =>
                            grid.weeks.map((week) => (
                                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a table element cannot take role grid.
                                <div className="contents" key={week[0]?.date} role="row">
                                    {week.map((cell) => (
                                        <CalendarDay
                                            aria-label={date.full(cell.date)}
                                            className={(day) =>
                                                cn(
                                                    "size-8",
                                                    dayClass({
                                                        chosen: day.selected,
                                                        outside: day.outside,
                                                        today: day.today,
                                                    })
                                                )
                                            }
                                            key={cell.date}
                                            // A button is a tab stop by itself, and the kit gives the days
                                            // of another month no tabindex.
                                            render={(props, day) => (
                                                <button
                                                    {...props}
                                                    data-cursor=""
                                                    disabled={day.disabled}
                                                    type="button"
                                                    {...(day.outside && { tabIndex: -1 })}
                                                />
                                            )}
                                            value={cell.date}
                                        >
                                            {(day) => Number(day.date.slice(8))}
                                        </CalendarDay>
                                    ))}
                                </div>
                            ))
                        }
                    </CalendarGrid>
                </div>
            )}
            {footer ? <div className="text-app-caption text-app-muted mt-1 border-t pt-2.5">{footer}</div> : null}
        </Calendar>
    );
}
