import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { addLocalDays, daysBetween, localDayKey } from "./local-day";

export function loggedDays(month: Date, moments: readonly number[], zone = DEVICE_ZONE): boolean[] {
    const { shiftMonthStart, firstOfMonth } = zonedCalendar(zone);
    const start = firstOfMonth(month).getTime();
    const keys = new Set(moments.map((ms) => localDayKey(ms, zone)));
    const length = daysBetween(start, shiftMonthStart(new Date(start), 1).getTime());
    return Array.from({ length }, (_, offset) => keys.has(localDayKey(addLocalDays(start, offset, zone), zone)));
}
