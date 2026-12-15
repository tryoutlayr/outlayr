import { addDays, DEFAULT_CALENDAR, startOfDay as deviceDayStart } from "./calendar";
import type { CalendarSettings } from "./calendar";
import { utcDayStart, wall as wallDate } from "./ledger-zone";
import { addMonths } from "./recurrence";
import { DEVICE_ZONE, resolveWall, zonedCalendar } from "./zoned-calendar";
import type { LedgerZone } from "./zoned-calendar";

/** Mirrors the Swift `Budget.type` codes. */
export const BUDGET_TYPE = {
    day: 1,
    month: 3,
    week: 2,
    year: 4,
} as const;

export interface BudgetWindow {
    zone?: LedgerZone;
    end: Date;
    start: Date;
}

// A window opening at its day's first instant reads 01:00 on a day whose midnight the clocks skip, so a
// stepped edge goes back to its own day's first instant instead of carrying that hour forward.
const keepDayStart = (from: Date, to: Date) =>
    deviceDayStart(from).getTime() === from.getTime() ? deviceDayStart(to) : to;

const stepDays = (date: Date, n: number, wall: boolean) => {
    if (!wall) {
        return keepDayStart(date, addDays(date, n));
    }
    const d = new Date(date);
    d.setUTCDate(d.getUTCDate() + n);
    return d;
};

const stepMonths = (date: Date, n: number, wall: boolean) => {
    if (!wall) {
        return keepDayStart(date, addMonths(date, n, date.getDate()));
    }
    const d = new Date(
        Date.UTC(
            date.getUTCFullYear(),
            date.getUTCMonth() + n,
            1,
            date.getUTCHours(),
            date.getUTCMinutes(),
            date.getUTCSeconds(),
            date.getUTCMilliseconds()
        )
    );
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(date.getUTCDate(), lastDay));
    return d;
};

// true is for callers that already shifted their dates to wall time.
type BudgetClock = boolean | LedgerZone;

function clockZone(clock: BudgetClock): LedgerZone {
    return clock === true || clock === false ? DEVICE_ZONE : clock;
}

function stepPeriod(start: Date, type: number, direction: 1 | -1, clock: BudgetClock): Date {
    const zone = clockZone(clock);
    if (zone.timeZone === null) {
        return stepDate(start, type, direction, clock === true);
    }
    const ms = start.getTime();
    const local = wallDate(ms, zone.offsetAt(ms));
    // A day that opened at 01:00 still advances to midnight on an ordinary day.
    if (zonedCalendar(zone).startOfLocalDay(ms) === ms) {
        local.setTime(utcDayStart(local.getTime()));
    }
    const next = stepDate(local, type, direction, true);
    return next.getTime() === local.getTime() ? new Date(start) : resolveWall(next.getTime(), zone.offsetAt);
}

function stepDate(start: Date, type: number, direction: 1 | -1, clock: boolean): Date {
    switch (type) {
        case BUDGET_TYPE.day: {
            return stepDays(start, direction, clock);
        }
        case BUDGET_TYPE.week: {
            return stepDays(start, 7 * direction, clock);
        }
        case BUDGET_TYPE.month: {
            return stepMonths(start, direction, clock);
        }
        case BUDGET_TYPE.year: {
            return stepMonths(start, 12 * direction, clock);
        }
        default: {
            return new Date(start);
        }
    }
}

export function periodEnd(start: Date, type: number, clock: BudgetClock = false): Date {
    return stepPeriod(start, type, 1, clock);
}

export function previousPeriodStart(start: Date, type: number, clock: BudgetClock = false): Date {
    return stepPeriod(start, type, -1, clock);
}

export function budgetWindow(start: Date, end: Date, zone = DEVICE_ZONE): BudgetWindow {
    return zone.timeZone === null ? { end, start } : { end, start, zone };
}

export function startOfPeriod(
    now: Date,
    type: number,
    calendar: CalendarSettings = DEFAULT_CALENDAR,
    zone = DEVICE_ZONE
): Date {
    const { startOfDay, startOfWeek, monthPeriodStart, startOfYear } = zonedCalendar(zone);
    switch (type) {
        case BUDGET_TYPE.day: {
            return startOfDay(now);
        }
        case BUDGET_TYPE.week: {
            return startOfWeek(now, calendar.firstWeekday);
        }
        case BUDGET_TYPE.month: {
            return monthPeriodStart(now, calendar.firstDayOfMonth);
        }
        case BUDGET_TYPE.year: {
            return startOfYear(now);
        }
        default: {
            return startOfDay(now);
        }
    }
}

// The `end > start` guard stops an unknown or zero-length type from looping forever.
export function advanceBudgetWindow(
    startDate: Date,
    type: number,
    now: Date,
    clock: BudgetClock = false
): BudgetWindow {
    let start = new Date(startDate);
    let end = periodEnd(start, type, clock);
    while (end.getTime() <= now.getTime() && end.getTime() > start.getTime()) {
        start = end;
        end = periodEnd(start, type, clock);
    }
    return budgetWindow(start, end, clockZone(clock));
}

export function shiftWindow(start: Date, type: number, offset: number, zone = DEVICE_ZONE): BudgetWindow {
    let cursor = new Date(start);
    for (let step = 0; step < Math.abs(offset); step += 1) {
        const next = offset < 0 ? previousPeriodStart(cursor, type, zone) : periodEnd(cursor, type, zone);
        if (next.getTime() === cursor.getTime()) {
            break;
        }
        cursor = next;
    }
    return budgetWindow(cursor, periodEnd(cursor, type, zone), zone);
}

/** 100 years of months, or three of days. */
const MAX_PERIODS_BACK = 1200;

// The oldest entry is the floor, not the budget's anchor: the anchor rolls forward.
export function periodsBackTo(currentStart: Date, type: number, earliest: Date | null, zone = DEVICE_ZONE): number {
    if (!earliest) {
        return 0;
    }
    let steps = 0;
    let start = currentStart;
    while (steps < MAX_PERIODS_BACK && start.getTime() > earliest.getTime()) {
        const previous = previousPeriodStart(start, type, zone);
        if (previous.getTime() >= start.getTime()) {
            break;
        }
        start = previous;
        steps += 1;
    }
    return steps;
}

// Before #1041 a start on a skipped midnight carried that day's first hour into every saved edge. Walking
// back at the same time of day finds that day again. The walk stops a period before the budget existed,
// since a picked start is never older, so a midnight from another zone isn't matched to an earlier skip.
export function healSkippedMidnightStart(start: Date, type: number, created: Date | null, zone = DEVICE_ZONE): Date {
    const { startOfDay, parts } = zonedCalendar(zone);
    const { hours, minutes } = parts(start.getTime());
    const readsMidnight = hours === 0 && minutes === 0;
    if (!created || readsMidnight || startOfDay(start).getTime() === start.getTime()) {
        return start;
    }
    const floor = previousPeriodStart(created, type, zone).getTime();
    let cursor = start;
    let previous = previousPeriodStart(cursor, type, zone);
    while (previous.getTime() >= floor && previous.getTime() < cursor.getTime()) {
        if (startOfDay(previous).getTime() === previous.getTime()) {
            return startOfDay(start);
        }
        cursor = previous;
        previous = previousPeriodStart(cursor, type, zone);
    }
    return start;
}

export function windowEndMs(window: BudgetWindow, nowMs: number): number {
    return Math.min(window.end.getTime() - 1, nowMs);
}
