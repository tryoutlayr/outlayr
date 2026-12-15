import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import type { Language } from "@/i18n/languages";
import { runtimeLanguage } from "@/i18n/runtime";

import { dayOfMonth, monthAbbrevTitle } from "./dates";

export type CursorUnit = "day" | "week" | "month";

// The Log matches a day exactly and longer units on their first instant, so an unnormalized cursor finds nothing.
export function cursorStart(unit: CursorUnit, date: Date, firstWeekday = 1, zone = DEVICE_ZONE): Date {
    const { startOfDay, startOfWeek, firstOfMonth } = zonedCalendar(zone);
    switch (unit) {
        case "day": {
            return startOfDay(date);
        }
        case "week": {
            return startOfWeek(date, firstWeekday);
        }
        case "month": {
            return firstOfMonth(date);
        }
        default: {
            const unhandled: never = unit;
            throw new Error(`Unhandled cursor unit: ${String(unhandled)}`);
        }
    }
}

export function cursorEnd(unit: CursorUnit, date: Date, firstWeekday = 1, zone = DEVICE_ZONE): Date {
    if (zone.timeZone !== null) {
        return stepCursor(unit, date, 1, firstWeekday, zone);
    }
    const { addDays, addMonths } = zonedCalendar(zone);
    const start = cursorStart(unit, date, firstWeekday, zone);
    switch (unit) {
        case "day": {
            return addDays(start, 1);
        }
        case "week": {
            return addDays(start, 7);
        }
        case "month": {
            return addMonths(start, 1);
        }
        default: {
            const unhandled: never = unit;
            throw new Error(`Unhandled cursor unit: ${String(unhandled)}`);
        }
    }
}

export function stepCursor(unit: CursorUnit, date: Date, count: number, firstWeekday = 1, zone = DEVICE_ZONE): Date {
    const start = cursorStart(unit, date, firstWeekday, zone);
    const { addMonths, addDays } = zonedCalendar(zone);
    const moved = unit === "month" ? addMonths(start, count) : addDays(start, count * (unit === "week" ? 7 : 1));
    return cursorStart(unit, moved, firstWeekday, zone);
}

export function canStepForward(unit: CursorUnit, date: Date, now: Date, firstWeekday = 1, zone = DEVICE_ZONE): boolean {
    return stepCursor(unit, date, 1, firstWeekday, zone).getTime() <= now.getTime();
}

export function cursorLabel(
    unit: CursorUnit,
    date: Date,
    firstWeekday = 1,
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const start = cursorStart(unit, date, firstWeekday, zone);
    const { addDays, parts } = zonedCalendar(zone);
    const month = monthAbbrevTitle(start, language, zone);
    switch (unit) {
        case "day": {
            return `${dayOfMonth(start, language, zone)} ${month} ${parts(start.getTime()).year}`;
        }
        case "month": {
            return `${month} ${parts(start.getTime()).year}`;
        }
        case "week": {
            const end = addDays(start, 6);
            return `${dayOfMonth(start, language, zone)} ${month} – ${dayOfMonth(end, language, zone)} ${monthAbbrevTitle(end, language, zone)}`;
        }
        default: {
            const unhandled: never = unit;
            throw new Error(`Unhandled cursor unit: ${String(unhandled)}`);
        }
    }
}
