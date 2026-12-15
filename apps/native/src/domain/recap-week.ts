import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

const WEEK_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function recapWeekKey(start: Date, zone = DEVICE_ZONE): string {
    return zonedCalendar(zone).dayKey(start.getTime());
}

export function previousWeek(now: Date, firstWeekday: number, zone = DEVICE_ZONE): Date {
    const { addDays, startOfWeek, startOfDay } = zonedCalendar(zone);
    const previous = addDays(startOfWeek(now, firstWeekday), -7);
    return zone.timeZone === null ? previous : startOfDay(previous);
}

export function recapWeek(key: string | undefined, now: Date, firstWeekday: number, zone = DEVICE_ZONE): Date {
    const match = key === undefined ? null : WEEK_KEY.exec(key);
    if (match === null) {
        return previousWeek(now, firstWeekday, zone);
    }
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const { at, startOfWeek, parts } = zonedCalendar(zone);
    const parsed = at(year, month, day);
    const local = parts(parsed.getTime());
    const currentStart = startOfWeek(now, firstWeekday);
    const invalid =
        Number.isNaN(parsed.getTime()) || local.year !== year || local.month !== month || local.date !== day;
    // A key is the exact start it was made with, so a later first-weekday change cannot shift a delivered recap.
    return invalid || parsed.getTime() >= currentStart.getTime() ? previousWeek(now, firstWeekday, zone) : parsed;
}
