import { utcDateString } from "@outlayr/money/dates";
import { wall } from "@outlayr/money/ledger-zone";
import { DEVICE_ZONE, resolveWall, toPickerDate, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

export function addLocalDays(ms: number, days: number, zone = DEVICE_ZONE): number {
    return zonedCalendar(zone).addLocalDays(ms, days);
}

export function addLocalMonths(ms: number, months: number, zone = DEVICE_ZONE): Date {
    return zonedCalendar(zone).addLocalMonths(ms, months);
}

export function startOfLocalDay(ms: number, zone = DEVICE_ZONE): number {
    return zonedCalendar(zone).startOfLocalDay(ms);
}

export function localDayKey(ms: number, zone = DEVICE_ZONE): string {
    return zonedCalendar(zone).dayKey(ms);
}

export function tomorrowLocal(nowMs: number = Date.now(), zone = DEVICE_ZONE): Date {
    return zonedCalendar(zone).nextDayStart(nowMs);
}

export function daysBetween(fromMs: number, toMs: number): number {
    return Math.round((toMs - fromMs) / 86_400_000);
}

/** Naming a day keeps the clock time the entry already carries, in the ledger zone. */
export function sameTimeOnDay(day: Date, source: Date, zone: LedgerZone): Date {
    const calendar = zonedCalendar(zone);
    if (zone.timeZone !== null) {
        const { year, month, date } = calendar.parts(day.getTime());
        const { hours, minutes } = calendar.parts(source.getTime());
        const next = calendar.at(year, month, date, hours, minutes);
        return new Date(next.getTime() + source.getUTCSeconds() * 1000 + source.getUTCMilliseconds());
    }
    const next = calendar.startOfDay(day);
    next.setHours(source.getHours(), source.getMinutes(), source.getSeconds(), source.getMilliseconds());
    return next;
}

export interface PayDays {
    friday: Date;
    monthEnd: Date;
    tomorrow: Date;
}

const FRIDAY = 5;

export function payDays(nowMs: number, zone = DEVICE_ZONE): PayDays {
    const calendar = zonedCalendar(zone);
    const tomorrow = calendar.nextDayStart(nowMs);
    const { year, month } = calendar.parts(nowMs);
    let friday = new Date(calendar.addLocalDays(tomorrow.getTime(), 1));
    while (calendar.parts(friday.getTime()).weekday !== FRIDAY) {
        friday = zone.timeZone === null ? calendar.addDays(friday, 1) : calendar.nextDayStart(friday.getTime());
    }
    const thisMonthEnd = calendar.at(year, month + 1, 0);
    const monthEnd = thisMonthEnd.getTime() > nowMs ? thisMonthEnd : calendar.at(year, month + 2, 0);
    return { friday, monthEnd, tomorrow };
}

// Both SwiftUI and Material read the range in device time, even though Material selects UTC days.
export function pickerRange(range: { start?: Date; end?: Date }, zone: LedgerZone) {
    if (zone.timeZone === null) {
        return range;
    }
    return {
        start: range.start && toPickerDate(range.start, zone),
        end: range.end && toPickerDate(range.end, zone),
    };
}

// Material 3's picker shows the UTC day of its instant, so an evening entry west of Greenwich would open a day late.
export function utcPickerDay(date: Date, zone = DEVICE_ZONE): string {
    if (zone.timeZone !== null) {
        return `${localDayKey(date.getTime(), zone)}T00:00:00.000Z`;
    }
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString();
}

export function onUtcPickerDay(picked: Date, date: Date, zone = DEVICE_ZONE): Date {
    if (zone.timeZone !== null) {
        const local = wall(date.getTime(), zone.offsetAt(date.getTime()));
        const before = local.getTime();
        const next = local.setUTCFullYear(picked.getUTCFullYear(), picked.getUTCMonth(), picked.getUTCDate());
        // Material emits the initial selection on mount. Keep a repeated hour's second occurrence intact.
        return next === before ? date : resolveWall(next, zone.offsetAt);
    }
    const next = new Date(date);
    next.setFullYear(picked.getUTCFullYear(), picked.getUTCMonth(), picked.getUTCDate());
    return next;
}

/** Through UTC, so every day is 24 hours long. */
export function addDayKey(dateKey: string, days: number): string {
    const date = new Date(`${dateKey}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return utcDateString(date.getTime());
}
