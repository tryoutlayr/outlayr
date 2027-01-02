import { periodEnd, startOfPeriod } from "@outlayr/money/budget-window";
import type { CalendarSettings } from "@outlayr/money/calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

export interface PeriodRange {
    /** The period's last day, not the first of the next one. */
    last: Date;
    start: Date;
}

/** The week or month `nowMs` falls in, on the ledger's own clock. */
export function currentPeriod(nowMs: number, type: number, calendar: CalendarSettings, zone: LedgerZone): PeriodRange {
    const start = startOfPeriod(new Date(nowMs), type, calendar, zone);
    const last = zonedCalendar(zone).addLocalDays(periodEnd(start, type, zone).getTime(), -1);
    return { last: new Date(last), start };
}

/** Any week that holds today lies within this many days of it. */
export const DAYS_AROUND = 6;

export interface StripDay {
    date: number;
    key: string;
    weekday: number;
}

/** Today in the middle, with every day it can share a week with, whichever day that week starts on. */
export function daysAroundToday(nowMs: number, zone: LedgerZone): StripDay[] {
    const { addLocalDays, dayKey, parts } = zonedCalendar(zone);
    return Array.from({ length: DAYS_AROUND * 2 + 1 }, (_, index) => {
        const ms = addLocalDays(nowMs, index - DAYS_AROUND);
        const { date, weekday } = parts(ms);
        return { date, key: dayKey(ms), weekday };
    });
}
