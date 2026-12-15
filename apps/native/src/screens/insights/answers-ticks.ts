import type { BudgetWindow } from "@outlayr/money/budget-window";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { formatSentenceDate, monthAbbrev, weekdayInitial } from "@/domain/dates";
import type { InsightsPeriod } from "@/domain/insights";
import { daysBetween } from "@/domain/local-day";
import type { Language } from "@/i18n/languages";

import type { PaceTick } from "./components/answers-pace-chart";

const MONTH_TICK_DAYS = [0, 9, 19] as const;
const QUARTER_STARTS = [0, 3, 6, 9] as const;

export function paceTicks(period: InsightsPeriod, window: BudgetWindow, days: number, language: Language): PaceTick[] {
    const zone = window.zone ?? DEVICE_ZONE;
    const { addDays, parts, at } = zonedCalendar(zone);
    const dateOf = (day: number) => addDays(window.start, day);
    if (period === "week") {
        return Array.from({ length: days }, (_, day) => ({ day, label: weekdayInitial(dateOf(day), language, zone) }));
    }
    if (period === "year") {
        return QUARTER_STARTS.map((month) => {
            const date = at(parts(window.start.getTime()).year, month, 1);
            return {
                day: daysBetween(window.start.getTime(), date.getTime()),
                label: monthAbbrev(date, language, zone),
            };
        });
    }
    return [...MONTH_TICK_DAYS, days - 1].map((day) => ({
        day,
        label: day === 0 ? formatSentenceDate(dateOf(day), language, zone) : String(parts(dateOf(day).getTime()).date),
    }));
}
