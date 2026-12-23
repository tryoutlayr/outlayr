import { addDays } from "./calendar";
import { DAY_MS } from "./ledger-zone";
import { DEVICE_ZONE, resolveWall, zonedCalendar } from "./zoned-calendar";
import type { LedgerZone } from "./zoned-calendar";

// Mirrors the Swift `RecurringCadence` raw values, so a persisted `recurringType` reads the same in both apps.
export const RECURRING_TYPE = {
    daily: 1,
    monthly: 3,
    none: 0,
    weekly: 2,
    yearly: 4,
} as const;

export type RecurringType = (typeof RECURRING_TYPE)[keyof typeof RECURRING_TYPE];

/** In the order the picker renders them. */
export const SELECTABLE_RECURRING_TYPES: readonly RecurringType[] = [
    RECURRING_TYPE.daily,
    RECURRING_TYPE.weekly,
    RECURRING_TYPE.monthly,
    RECURRING_TYPE.yearly,
];

export function addMonths(date: Date, n: number, anchorDay: number): Date {
    const d = new Date(date);
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(anchorDay, lastDay));
    return d;
}

// A carrier clamped from 31 Jan to 28 Feb keeps advancing from 31, so every projection of a chain asks this
// rather than reading the day off the row it is standing on.
export function anchorDayOf(
    source: { date: Date; recurringAnchorDay: number | null },
    zone: LedgerZone = DEVICE_ZONE
): number {
    return source.recurringAnchorDay ?? zonedCalendar(zone).parts(source.date.getTime()).date;
}

function normalizeAnchor(anchorDay: number | null | undefined, from: Date) {
    if (anchorDay == null) {
        return from.getDate();
    }
    return Math.min(31, Math.max(1, Math.round(anchorDay)));
}

/** A bank posts a scheduled charge or paycheck this many days off its due date at most, and settling moves the row. */
export const SETTLE_WINDOW_DAYS = 4;

// The window is elapsed time, so 96 hours across a spring clock change can reach a fifth calendar day.
const SETTLE_REACH_DAYS = SETTLE_WINDOW_DAYS + 1;

/**
 * Months between the month a charge is dated in and the one it was due in: pay for the 1st can land on Oct 30. Counted
 * from Oct 30, the next step would be the same Nov 1 again.
 */
function monthsToDue(year: number, month: number, day: number, anchor: number): -1 | 0 | 1 {
    const lastOf = (offset: number) => new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate();
    if (lastOf(0) - day + Math.min(anchor, lastOf(1)) <= SETTLE_REACH_DAYS) {
        return 1;
    }
    return lastOf(-1) - Math.min(anchor, lastOf(-1)) + day <= SETTLE_REACH_DAYS ? -1 : 0;
}

interface WallClock {
    hours: number;
    milliseconds: number;
    minutes: number;
    seconds: number;
}

const wallClockOf = (date: Date): WallClock => ({
    hours: date.getHours(),
    milliseconds: date.getMilliseconds(),
    minutes: date.getMinutes(),
    seconds: date.getSeconds(),
});

// A zone that skips a wall time moves that occurrence forward, and a chained step would keep the moved hour. The
// map remembers the wall time the schedule asked for so the next step can put it back.
const intendedClock = new WeakMap<Date, WallClock>();

function atWallClock(day: Date, clock: WallClock): Date {
    const dated = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        clock.hours,
        clock.minutes,
        clock.seconds,
        clock.milliseconds
    );
    intendedClock.set(dated, clock);
    return dated;
}

// `anchorDay` lets the 31st come back in March after February clamped it; omitted, it anchors to `from`'s own day.
export function nextDate(from: Date, type: number, coefficient: number, anchorDay?: number | null): Date | null {
    const n = Number.isFinite(coefficient) ? Math.max(1, Math.round(coefficient)) : 1;
    const anchor = normalizeAnchor(anchorDay, from);
    const clock = intendedClock.get(from) ?? wallClockOf(from);
    const fromDue = (months: number) =>
        addMonths(from, monthsToDue(from.getFullYear(), from.getMonth(), from.getDate(), anchor) + months, anchor);
    switch (type) {
        case RECURRING_TYPE.daily: {
            return atWallClock(addDays(from, n), clock);
        }
        case RECURRING_TYPE.weekly: {
            return atWallClock(addDays(from, 7 * n), clock);
        }
        case RECURRING_TYPE.monthly: {
            return atWallClock(fromDue(n), clock);
        }
        case RECURRING_TYPE.yearly: {
            return atWallClock(fromDue(12 * n), clock);
        }
        default: {
            return null;
        }
    }
}

export interface ScheduledCharge {
    clamped: boolean;
    date: Date;
}

// Walked exactly as the back-fill walks, so what the form promises is what the ledger later writes.
export function schedulePreview(
    firstPayment: Date,
    type: number,
    coefficient: number,
    count: number
): ScheduledCharge[] {
    const anchorDay = firstPayment.getDate();
    const charges: ScheduledCharge[] = [];
    let holding = firstPayment;

    for (let i = 0; i < count; i += 1) {
        const advanced = nextDate(holding, type, coefficient, anchorDay);
        if (advanced == null) {
            break;
        }
        charges.push({
            clamped:
                (type === RECURRING_TYPE.monthly || type === RECURRING_TYPE.yearly) && advanced.getDate() !== anchorDay,
            date: advanced,
        });
        holding = advanced;
    }

    return charges;
}

export const MAX_INTERVAL = 30;

// `from` is a member of its own schedule, so a charge still ahead of today is the landing. Walked, not projected,
// so month clamping matches every occurrence the back-fill writes.
export function nextLanding(
    from: Date,
    type: number,
    coefficient: number,
    endDate: Date | null,
    now: Date,
    anchorDay?: number | null,
    zone: LedgerZone = DEVICE_ZONE
): Date | null {
    return nextLandingStep(from, type, coefficient, endDate, now, anchorDay, zone)?.date ?? null;
}

export function nextLandingStep(
    from: Date,
    type: number,
    coefficient: number,
    endDate: Date | null,
    now: Date,
    anchorDay?: number | null,
    zone: LedgerZone = DEVICE_ZONE
): { date: Date; step: number } | null {
    const { startOfDay: dayStart, parts } = zonedCalendar(zone);
    const today = dayStart(now);
    const endLimit = endDate == null ? null : dayStart(endDate);
    const anchor = anchorDay ?? parts(from.getTime()).date;
    const advance = (at: Date): Date | null => nextDateInZone(zone, at, type, coefficient, anchor);
    const pastEndLimit = (at: Date): boolean => endLimit != null && dayStart(at).getTime() > endLimit.getTime();

    // Checked first, so a future-dated one-off is never mistaken for a pending subscription charge.
    if (advance(from) == null) {
        return null;
    }

    // Strictly after: `scheduleSuccessor` passes a carrier dated today or earlier, and a same-day `from` would
    // succeed itself and stall the chain forever.
    if (dayStart(from).getTime() > today.getTime()) {
        return pastEndLimit(from) ? null : { date: from, step: 0 };
    }

    let step = 1;
    let holding = from;
    let advanced = advance(holding);
    while (advanced != null && dayStart(advanced).getTime() > dayStart(holding).getTime()) {
        if (pastEndLimit(advanced)) {
            return null;
        }
        if (dayStart(advanced).getTime() > today.getTime()) {
            return { date: advanced, step };
        }
        step += 1;
        holding = advanced;
        advanced = advance(holding);
    }
    return null;
}

export function landingDate(
    row: { date: Date; recurringAnchorDay: number | null; recurringCoefficient: number | null; recurringType: number },
    now: Date,
    zone: LedgerZone = DEVICE_ZONE
): Date {
    if (row.date.getTime() > now.getTime()) {
        return row.date;
    }
    // Not the stored `day`: that is midnight in the writing device's zone and can read as the day before here.
    return (
        nextDateInZone(
            zone,
            zonedCalendar(zone).startOfDay(row.date),
            row.recurringType,
            row.recurringCoefficient ?? 1,
            anchorDayOf(row, zone)
        ) ?? row.date
    );
}

/** `nextDate` on the ledger's wall clock, read with UTC getters so the browser's own zone never leaks in. */
export function stepWall(wallMs: number, type: number, every: number, anchor: number): number | null {
    const n = Number.isFinite(every) ? Math.max(1, Math.round(every)) : 1;
    if (type === RECURRING_TYPE.daily) {
        return wallMs + n * DAY_MS;
    }
    if (type === RECURRING_TYPE.weekly) {
        return wallMs + 7 * n * DAY_MS;
    }
    const months = { [RECURRING_TYPE.monthly]: n, [RECURRING_TYPE.yearly]: 12 * n }[type];
    if (months === undefined) {
        return null;
    }
    const at = new Date(wallMs);
    const year = at.getUTCFullYear();
    const day = Math.min(31, Math.max(1, Math.round(anchor)));
    const month = at.getUTCMonth() + monthsToDue(year, at.getUTCMonth(), at.getUTCDate(), day) + months;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return Date.UTC(
        year,
        month,
        Math.min(day, last),
        at.getUTCHours(),
        at.getUTCMinutes(),
        at.getUTCSeconds(),
        at.getUTCMilliseconds()
    );
}

// A skipped hour moves one charge forward. The next step still starts from the requested wall time.
const skippedWall = new WeakMap<Date, number>();

export function nextDateInZone(
    zone: LedgerZone,
    from: Date,
    type: number,
    coefficient: number,
    anchorDay?: number | null
): Date | null {
    if (zone.timeZone === null) {
        return nextDate(from, type, coefficient, anchorDay);
    }
    const ms = from.getTime();
    const wallMs = skippedWall.get(from) ?? ms + zone.offsetAt(ms);
    const advanced = stepWall(wallMs, type, coefficient, anchorDay ?? new Date(wallMs).getUTCDate());
    if (advanced === null) {
        return null;
    }
    const next = resolveWall(advanced, zone.offsetAt);
    const instant = next.getTime();
    if (instant + zone.offsetAt(instant) !== advanced) {
        skippedWall.set(next, advanced);
    }
    return next;
}
