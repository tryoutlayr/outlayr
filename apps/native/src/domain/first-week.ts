import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";

import { addLocalDays, daysBetween, localDayKey, startOfLocalDay } from "./local-day";

export const WEEK_DAYS = 7;
// Counted from the first entry's day, that day being day 1.
const SHOWN_FROM_DAY = 7;
export const SHOWN_THROUGH_DAY = 14;
const MIN_ENTRIES = 5;
const MIN_DAYS = 3;

export interface FirstWeekEntry {
    categoryId: string | null;
    date: number;
}

export interface FirstWeek {
    categories: number;
    /** Local days with an entry, out of `WEEK_DAYS`. */
    days: number;
    entries: number;
}

/** The first week after `firstMs` is up to `firstWeekEnd`, so a card on day 14 still shows only that week. */
export const firstWeekEnd = (firstMs: number, zone = DEVICE_ZONE): number => addLocalDays(firstMs, WEEK_DAYS, zone);

/** Days 7 to 14 for an owner who logged enough in their first week, else null. */
export function firstWeekOf(
    firstMs: number,
    entries: readonly FirstWeekEntry[],
    nowMs: number,
    zone = DEVICE_ZONE
): FirstWeek | null {
    const elapsed = daysBetween(startOfLocalDay(firstMs, zone), startOfLocalDay(nowMs, zone)) + 1;
    if (elapsed < SHOWN_FROM_DAY || elapsed > SHOWN_THROUGH_DAY) {
        return null;
    }
    const end = firstWeekEnd(firstMs, zone);
    const week = entries.filter((entry) => entry.date < end);
    const days = new Set(week.map((entry) => localDayKey(entry.date, zone))).size;
    if (week.length < MIN_ENTRIES || days < MIN_DAYS) {
        return null;
    }
    const categories = new Set(week.flatMap((entry) => (entry.categoryId === null ? [] : [entry.categoryId]))).size;
    return { categories, days, entries: week.length };
}
