import * as local from "./calendar";
import {
    DAY_MS,
    dayStart,
    deviceOffset,
    fromWall,
    isoDay,
    utcDayStart,
    wall,
    zoneCalendar,
    zoneOffsets,
} from "./ledger-zone";
import type { OffsetAt } from "./ledger-zone";

export interface LedgerZone {
    readonly timeZone: string | null;
    readonly offsetAt: OffsetAt;
}

export const DEVICE_ZONE: LedgerZone = { timeZone: null, offsetAt: deviceOffset };

const named = new Map<string, LedgerZone>();

// One object per zone, so hooks and atoms keyed on it keep their identity across renders.
export function namedZone(timeZone: string): LedgerZone | null {
    const offsetAt = zoneOffsets(timeZone);
    if (offsetAt === null) {
        return null;
    }
    const kept = named.get(timeZone);
    if (kept?.offsetAt === offsetAt) {
        return kept;
    }
    const zone = { timeZone, offsetAt };
    named.set(timeZone, zone);
    return zone;
}

export interface ZonedCalendar {
    readonly calendar: local.LedgerCalendar;
    readonly startOfDay: typeof local.startOfDay;
    readonly firstOfMonth: typeof local.firstOfMonth;
    readonly startOfWeek: typeof local.startOfWeek;
    readonly monthPeriodStart: typeof local.monthPeriodStart;
    readonly startOfYear: typeof local.startOfYear;
    readonly addDays: typeof local.addDays;
    readonly addMonths: typeof local.addMonths;
    readonly shiftMonthStart: typeof local.addMonths;
    readonly startOfLocalDay: typeof local.startOfLocalDay;
    readonly addLocalDays: typeof local.addLocalDays;
    readonly addLocalMonths: typeof local.addLocalMonths;
    readonly dayKey: (ms: number) => string;
    readonly nextDayStart: (ms?: number) => Date;
    readonly parts: (ms: number) => {
        year: number;
        month: number;
        date: number;
        weekday: number;
        hours: number;
        minutes: number;
    };
    readonly at: (year: number, month: number, date: number, hours?: number, minutes?: number) => Date;
}

const device: ZonedCalendar = {
    calendar: local.deviceCalendar,
    startOfDay: local.startOfDay,
    firstOfMonth: local.firstOfMonth,
    startOfWeek: local.startOfWeek,
    monthPeriodStart: local.monthPeriodStart,
    startOfYear: local.startOfYear,
    addDays: local.addDays,
    addMonths: local.addMonths,
    shiftMonthStart: local.addMonths,
    startOfLocalDay: local.startOfLocalDay,
    addLocalDays: local.addLocalDays,
    addLocalMonths: local.addLocalMonths,
    dayKey(ms) {
        const date = new Date(ms);
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${date.getFullYear()}-${month}-${day}`;
    },
    nextDayStart: (ms = Date.now()) => new Date(local.addLocalDays(ms, 1)),
    parts(ms) {
        const d = new Date(ms);
        return {
            year: d.getFullYear(),
            month: d.getMonth(),
            date: d.getDate(),
            weekday: d.getDay(),
            hours: d.getHours(),
            minutes: d.getMinutes(),
        };
    },
    at: (year, month, date, hours = 0, minutes = 0) => new Date(year, month, date, hours, minutes),
};

export function resolveWall(ms: number, offsetAt: OffsetAt): Date {
    if (ms % DAY_MS === 0) {
        return new Date(dayStart(ms, offsetAt));
    }
    // Date prefers the earlier occurrence in an overlap and advances through a gap.
    // Both use the pre-transition offset when fromWall has two answers or none.
    const candidate = fromWall(ms, offsetAt);
    const before = ms - offsetAt(ms - DAY_MS);
    if (candidate === before || before + offsetAt(before) === ms) {
        return new Date(before);
    }
    return new Date(candidate + offsetAt(candidate) === ms ? candidate : before);
}

// Native pickers read the device clock. Resolve on the receiving clock, where the offset may change that day.
export function toPickerDate(date: Date, zone: LedgerZone): Date {
    const ms = date.getTime();
    return zone.timeZone === null ? date : resolveWall(ms + zone.offsetAt(ms), deviceOffset);
}

export function fromPickerDate(picked: Date, zone: LedgerZone): Date {
    const ms = picked.getTime();
    return zone.timeZone === null ? picked : resolveWall(ms + deviceOffset(ms), zone.offsetAt);
}

function namedCalendar(offsetAt: OffsetAt): ZonedCalendar {
    const toWall = (ms: number) => wall(ms, offsetAt(ms));

    const resolve = (ms: number) => resolveWall(ms, offsetAt);

    const at = (year: number, month: number, date: number, hours = 0, minutes = 0) =>
        resolve(Date.UTC(year, month, date, hours, minutes));

    function addLocalDays(ms: number, days: number) {
        const d = toWall(ms);
        return dayStart(utcDayStart(d.setUTCDate(d.getUTCDate() + days)), offsetAt);
    }

    function monthPeriodStart(date: Date, firstDayOfMonth = 1, offset = 0) {
        const d = toWall(date.getTime());
        const anchor = Math.min(Math.max(1, firstDayOfMonth), 28);
        return at(d.getUTCFullYear(), d.getUTCMonth() + offset - (d.getUTCDate() < anchor ? 1 : 0), anchor);
    }

    return {
        calendar: zoneCalendar(offsetAt),
        at,
        addLocalDays,
        monthPeriodStart,
        // A skipped first midnight must not carry 01:00 to the next month.
        shiftMonthStart: (date, months) => monthPeriodStart(date, 1, months),
        startOfDay: (date) => new Date(addLocalDays(date.getTime(), 0)),
        startOfLocalDay: (ms) => addLocalDays(ms, 0),
        firstOfMonth: (date) => monthPeriodStart(date),
        startOfYear: (date) => at(toWall(date.getTime()).getUTCFullYear(), 0, 1),
        startOfWeek(date, firstWeekday = 1) {
            const d = toWall(date.getTime());
            const offset = (d.getUTCDay() - (firstWeekday - 1) + 7) % 7;
            return at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - offset);
        },
        addDays(date, n) {
            const d = toWall(date.getTime());
            return resolve(d.setUTCDate(d.getUTCDate() + n));
        },
        addMonths(date, n) {
            const d = toWall(date.getTime());
            return resolve(d.setUTCMonth(d.getUTCMonth() + n));
        },
        addLocalMonths(ms, n) {
            const d = toWall(ms);
            const year = d.getUTCFullYear();
            const month = d.getUTCMonth() + n;
            const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
            return at(year, month, Math.min(d.getUTCDate(), last));
        },
        dayKey: (ms) => isoDay(ms, offsetAt(ms)),
        nextDayStart: (ms = Date.now()) => new Date(addLocalDays(ms, 1)),
        parts(ms) {
            const d = toWall(ms);
            return {
                year: d.getUTCFullYear(),
                month: d.getUTCMonth(),
                date: d.getUTCDate(),
                weekday: d.getUTCDay(),
                hours: d.getUTCHours(),
                minutes: d.getUTCMinutes(),
            };
        },
    };
}

const calendars = new WeakMap<OffsetAt, ZonedCalendar>();

export function zonedCalendar({ timeZone, offsetAt }: LedgerZone): ZonedCalendar {
    if (timeZone === null) {
        return device;
    }
    let calendar = calendars.get(offsetAt);
    if (calendar === undefined) {
        calendar = namedCalendar(offsetAt);
        calendars.set(offsetAt, calendar);
    }
    return calendar;
}
