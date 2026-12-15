export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const EARLIEST = Date.UTC(1900, 0, 1);

type Offset = (instant: number) => number;
export interface Change {
    at: number;
    before: number;
}

export interface Moment {
    instant: number;
    zone: string;
}

const GMT = /GMT(?:([+-])(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

export function intlOffset(zone: string): Offset {
    const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
    return (instant) => {
        const label = format.format(instant);
        const match = GMT.exec(label);
        if (!match) {
            throw new Error(`Unexpected longOffset in ${label}`);
        }
        const [, sign, hours = "0", minutes = "0", seconds = "0"] = match;
        return (sign === "-" ? -1 : 1) * (Number(hours) * HOUR + Number(minutes) * 60_000 + Number(seconds) * 1000);
    };
}

export function offsetOrNull(zone: string | null, instant: number) {
    if (zone === null) {
        return null;
    }
    let offset: Offset;
    try {
        offset = intlOffset(zone);
    } catch {
        return null;
    }
    return offset(instant);
}

export function selection(home: string | null, device: string | null, instant: number) {
    const homeOffset = offsetOrNull(home, instant);
    const deviceOffset = offsetOrNull(device, instant);
    const selected = [
        { zone: home, offset: homeOffset },
        { zone: device, offset: deviceOffset },
    ].find(({ offset }) => offset !== null);
    return { device: deviceOffset, home: homeOffset, name: selected?.zone ?? null };
}

// In a span shorter than a day equal endpoints rule out a change in the sampled zones.
export function intlChanges(offset: Offset, start: number, end: number): Change[] {
    const changes: Change[] = [];
    function visit(left: number, right: number, before: number, after: number) {
        if (right - left < DAY && before === after) {
            return;
        }
        if (right - left === 1) {
            changes.push({ at: right, before });
            return;
        }
        const mid = left + Math.trunc((right - left) / 2);
        const between = offset(mid);
        visit(left, mid, before, between);
        visit(mid, right, between, after);
    }
    if (end > start) {
        visit(start, end, offset(start), offset(end));
    }
    return changes;
}

// Intersect the wall date with each constant-offset interval, keeping the first nonempty intersection.
function opening(date: number, offset: Offset) {
    const left = date - 18 * HOUR;
    const right = date + 18 * HOUR;
    const changes = intlChanges(offset, left, right);
    let start = left;
    const instants: number[] = [];
    for (const { at, before } of [...changes, { at: right, before: offset(right) }]) {
        const first = Math.max(start, date - before);
        if (first < at && first + before < date + DAY) {
            instants.push(first);
        }
        start = at;
    }
    const [first] = instants;
    if (first === undefined) {
        throw new Error(`Missing local date ${new Date(date).toISOString()}`);
    }
    const midnights = instants.filter((t) => t + offset(t) === date);
    return { first, repeated: midnights.length > 1, skipped: midnights.length === 0 };
}

export function filing({ instant, zone }: Moment) {
    const offset = intlOffset(zone);
    const local = new Date(instant + offset(instant));
    const dayOfMonth = local.getUTCDate();
    const day = opening(local.setUTCHours(0, 0, 0, 0), offset);
    const month = opening(local.setUTCDate(1), offset);
    const filed = { day: day.first, month: month.first };
    return { day, result: { calendar: { ...filed, dayOfMonth }, filed } };
}

export interface WindowHistory extends Moment {
    monthsAgo: number;
    payday: number;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function windowOf({ instant, zone, monthsAgo, payday }: WindowHistory) {
    const offset = intlOffset(zone);
    const today = new Date(instant + offset(instant));
    const anchor = Math.max(1, Math.min(payday, 28));
    const cursor = new Date(today);
    cursor.setUTCHours(0, 0, 0, 0);
    // Walking dates avoids deciding which month contains the most recent payday by arithmetic.
    for (let remaining = monthsAgo; ; cursor.setUTCDate(cursor.getUTCDate() - 1)) {
        if (cursor.getUTCDate() === anchor) {
            if (remaining === 0) {
                break;
            }
            remaining -= 1;
        }
    }
    const first = cursor.getTime();
    const start = opening(first, offset);
    const end = opening(cursor.setUTCMonth(cursor.getUTCMonth() + 1), offset);
    return {
        crossesYear: monthsAgo > 0 && new Date(first).getUTCFullYear() < today.getUTCFullYear(),
        onPayday: today.getUTCDate() === anchor,
        result: { end: end.first, from: iso(first), start: start.first, to: iso(cursor.getTime() - DAY) },
        skipped: start.skipped || end.skipped,
        repeated: start.repeated || end.repeated,
    };
}

export function storedOffset(day: number, hint?: number) {
    const midnight = new Date(day).setUTCHours(0, 0, 0, 0);
    if (hint !== undefined && [midnight, midnight + DAY].includes(day + hint)) {
        return hint;
    }
    return new Date(day - 10 * HOUR - 1).setUTCHours(24, 0, 0, 0) - day;
}

export interface WallTime {
    wallMs: number;
    zone: string;
}

export function wallInstants({ wallMs, zone }: WallTime) {
    const offset = intlOffset(zone);
    const before = offset(wallMs - DAY);
    const after = offset(wallMs + DAY);
    const candidates = [...new Set([before, after])];
    const matches = (wall: number) => candidates.map((o) => wall - o).filter((t) => t + offset(t) === wall);
    const exact = matches(wallMs);
    const jump = after - before;
    return {
        count: exact.length,
        allowed: exact.length ? exact : [...matches(wallMs - jump), ...matches(wallMs + jump)],
    };
}

export interface Clock extends Moment {
    offsetMs: number;
}

export function clockReadings({ instant, offsetMs, zone }: Clock) {
    return {
        day: iso(instant + offsetMs),
        midnight: new Date(instant).setUTCHours(0, 0, 0, 0),
        device: instant < 0 ? null : intlOffset(zone)(instant),
    };
}
