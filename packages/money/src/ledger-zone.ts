import type { LedgerCalendar } from "./calendar";
import { utcDateString } from "./dates";

export const DAY_MS = 86_400_000;
const FARTHEST_WEST_MS = 10 * 3_600_000;
const LATEST_PAYDAY = 28;

export type OffsetAt = (instant: number) => number;

export function firstOffsetChange(from: number, to: number, offset: number, offsetAt: OffsetAt) {
    let [low, high] = [from, to];
    while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        [low, high] = offsetAt(mid) === offset ? [mid, high] : [low, mid];
    }
    return high;
}

// A daily sample brackets a change. Find its first millisecond so a row right on the cut uses the new offset.
export function offsetTransitions(offsetAt: OffsetAt, start: number, end: number) {
    const changes: { at: number; before: number }[] = [];
    let before = offsetAt(start);
    for (let day = start; day < end; day += DAY_MS) {
        const right = Math.min(day + DAY_MS, end);
        const after = offsetAt(right);
        if (before === after) {
            continue;
        }
        changes.push({ at: firstOffsetChange(day, right, before, offsetAt), before });
        before = after;
    }
    return changes;
}

const fixedOffsets = new Map<number, OffsetAt>();
const MAX_FIXED_OFFSETS = 256;

// The same offset is the same function, so a ledger keyed on its clock stays cached.
// Capped: the offset can come from a stored day, which a long-lived server reads for every user.
export function fixedOffset(offsetMs: number): OffsetAt {
    let offsetAt = fixedOffsets.get(offsetMs);
    if (offsetAt === undefined) {
        if (fixedOffsets.size >= MAX_FIXED_OFFSETS) {
            fixedOffsets.clear();
        }
        offsetAt = () => offsetMs;
        fixedOffsets.set(offsetMs, offsetAt);
    }
    return offsetAt;
}

export const deviceOffset: OffsetAt = (instant) => -new Date(instant).getTimezoneOffset() * 60_000;

const OFFSET_BUCKET_MS = DAY_MS;
const CACHED_RANGE_MS = 8_000_000_000_000_000;
// About 22 years of days per zone; a longer history refills the cache rather than growing it.
const MAX_CACHED_DAYS = 8192;

// One per zone for the life of the module: its day cache is what keeps revaluing a ledger cheap.
// Capped, since Intl accepts endless spellings of a zone and a long-lived server reads them from user settings.
const zones = new Map<string, OffsetAt>();
const MAX_ZONES = 64;

export function zoneOffsets(timeZone: string): OffsetAt | null {
    const kept = zones.get(timeZone);
    if (kept !== undefined) {
        return kept;
    }
    const zone = buildZoneOffsets(timeZone);
    if (zone !== null) {
        if (zones.size >= MAX_ZONES) {
            zones.clear();
        }
        zones.set(timeZone, zone);
    }
    return zone;
}

// The chosen home zone wins over the one old phone builds keep mirroring; a name Intl rejects is skipped.
export function ledgerZoneName(homeTimeZone: string | null, timeZone: string | null): string | null {
    return [homeTimeZone, timeZone].find((name) => name !== null && zoneOffsets(name) !== null) ?? null;
}

// A ledger no one named a zone for keeps the offset its newest entry was filed with, UTC before the first.
export const fallbackZone = (newestDay: number | undefined): OffsetAt =>
    fixedOffset(newestDay === undefined ? 0 : utcOffsetOf(newestDay));

function buildZoneOffsets(timeZone: string): OffsetAt | null {
    let format: Intl.DateTimeFormat;
    try {
        format = new Intl.DateTimeFormat("en-US", {
            day: "numeric",
            hour: "numeric",
            hourCycle: "h23",
            minute: "numeric",
            month: "numeric",
            second: "numeric",
            timeZone,
            year: "numeric",
        });
    } catch {
        return null;
    }
    const exact = (instant: number) => {
        const parts = new Map(format.formatToParts(instant).map((part) => [part.type, Number(part.value)]));
        const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? 0;
        const wallMs = Date.UTC(
            part("year"),
            part("month") - 1,
            part("day"),
            part("hour"),
            part("minute"),
            part("second")
        );
        return wallMs - Math.floor(instant / 1000) * 1000;
    };
    const steady = new Map<number, number | null>();
    return (instant) => {
        if (!(Math.abs(instant) <= CACHED_RANGE_MS)) {
            return exact(instant);
        }
        const bucket = Math.floor(instant / OFFSET_BUCKET_MS);
        let offset = steady.get(bucket);
        if (offset === undefined) {
            if (steady.size >= MAX_CACHED_DAYS) {
                steady.clear();
            }
            const first = exact(bucket * OFFSET_BUCKET_MS);
            offset = first === exact((bucket + 1) * OFFSET_BUCKET_MS - 1) ? first : null;
            steady.set(bucket, offset);
        }
        return offset ?? exact(instant);
    };
}

export const fromWall = (wallMs: number, offsetAt: OffsetAt) => wallMs - offsetAt(wallMs - offsetAt(wallMs));

// Midnight can be skipped (Santiago) or repeat (Amman) at a DST change; the day starts at its earliest instant.
export function dayStart(wallMidnightMs: number, offsetAt: OffsetAt) {
    const before = wallMidnightMs - offsetAt(wallMidnightMs - DAY_MS);
    const after = wallMidnightMs - offsetAt(wallMidnightMs + DAY_MS);
    const valid = [before, after].filter((instant) => instant + offsetAt(instant) === wallMidnightMs);
    return valid.length > 0 ? Math.min(...valid) : before;
}

export function utcOffsetOf(calendarDay: number, hintMs?: number): number {
    const sinceUtcMidnight = ((calendarDay % DAY_MS) + DAY_MS) % DAY_MS;
    const west = 0 - sinceUtcMidnight;
    const east = DAY_MS - sinceUtcMidnight;
    if (hintMs === west || hintMs === east) {
        return hintMs;
    }
    return sinceUtcMidnight <= FARTHEST_WEST_MS ? west : east;
}

export const wallDay = (date: Date) => date.toISOString().slice(0, 10);

export function monthWindow(now: number, offsetAt: OffsetAt, firstDayOfMonth: number, monthsAgo: number) {
    const local = new Date(now + offsetAt(now));
    const anchor = Math.min(Math.max(1, firstDayOfMonth), LATEST_PAYDAY);
    const month = local.getUTCMonth() - monthsAgo - (local.getUTCDate() < anchor ? 1 : 0);
    const first = Date.UTC(local.getUTCFullYear(), month, anchor);
    const next = Date.UTC(local.getUTCFullYear(), month + 1, anchor);
    return {
        end: dayStart(next, offsetAt),
        from: wallDay(new Date(first)),
        start: dayStart(first, offsetAt),
        to: wallDay(new Date(next - DAY_MS)),
    };
}

export const wall = (instant: number, offsetMs: number) => new Date(instant + offsetMs);
export const isoDay = (instant: number, offsetMs: number) => utcDateString(instant + offsetMs);
export const wallMidnight = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const wallNoon = (day: string) => Date.parse(`${day}T12:00:00Z`);

export const utcDayStart = (instant: number) => Math.floor(instant / DAY_MS) * DAY_MS;

export function filedOn(instant: number, offsetAt: OffsetAt) {
    const local = new Date(instant + offsetAt(instant));
    return {
        day: dayStart(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()), offsetAt),
        month: dayStart(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1), offsetAt),
    };
}

export const zoneCalendar =
    (offsetAt: OffsetAt): LedgerCalendar =>
    (date) => {
        const instant = date.getTime();
        const filed = filedOn(instant, offsetAt);
        return {
            day: new Date(filed.day),
            dayOfMonth: wall(instant, offsetAt(instant)).getUTCDate(),
            month: new Date(filed.month),
        };
    };
