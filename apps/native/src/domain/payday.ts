import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

/** The 31st clamps to every month's end, so it is how a schedule stores "last day". */
export const LAST_DAY = 31;

export type PayPattern =
    | { kind: "monthly"; day: number }
    | { days: readonly [number, number]; kind: "twice" }
    | { kind: "weekly"; weekday: number }
    | { kind: "fortnightly"; weekday: number };

export type PayRhythm = PayPattern["kind"];

export interface PaySchedule {
    anchorDay: number | null;
    coefficient: number;
    date: Date;
    type: number;
}

export const DEFAULT_PATTERN = {
    fortnightly: { kind: "fortnightly", weekday: 5 },
    monthly: { day: LAST_DAY, kind: "monthly" },
    twice: { days: [15, LAST_DAY], kind: "twice" },
    weekly: { kind: "weekly", weekday: 5 },
} as const satisfies { [Rhythm in PayRhythm]: Extract<PayPattern, { kind: Rhythm }> };

/** Two different days, the earlier one first. */
export function twiceOn(first: number, second: number): PayPattern {
    if (first === second) {
        return { day: first, kind: "monthly" };
    }
    return { days: first < second ? [first, second] : [second, first], kind: "twice" };
}

/**
 * The pattern's days from `from` on, `from` included, each at the start of its day. Every two weeks lists every week:
 * either phase may be the person's, and picking one settles it.
 */
export function payDates(pattern: PayPattern, from: Date, count: number, zone: LedgerZone): Date[] {
    const calendar = zonedCalendar(zone);
    const start = calendar.startOfDay(from);
    const { month, weekday, year } = calendar.parts(start.getTime());
    if (pattern.kind === "weekly" || pattern.kind === "fortnightly") {
        const first = calendar.addDays(start, (pattern.weekday - weekday + 7) % 7);
        return Array.from({ length: count }, (_, index) => calendar.addDays(first, index * 7));
    }
    const days = pattern.kind === "twice" ? pattern.days : [pattern.day];
    const dates: Date[] = [];
    for (let offset = 0; dates.length < count; offset += 1) {
        const lastDay = new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate();
        const inMonth = [...new Set(days.map((day) => Math.min(day, lastDay)))].map((day) =>
            calendar.at(year, month + offset, day)
        );
        dates.push(...inMonth.filter((date) => date.getTime() >= start.getTime()));
    }
    return dates.slice(0, count);
}

/** What the person will actually be paid on after picking `next`. */
export function paydaysFrom(pattern: PayPattern, next: Date, count: number, zone: LedgerZone): Date[] {
    if (pattern.kind !== "fortnightly") {
        return payDates(pattern, next, count, zone);
    }
    const calendar = zonedCalendar(zone);
    const first = calendar.startOfDay(next);
    return Array.from({ length: count }, (_, index) => calendar.addDays(first, index * 14));
}

/**
 * Twice a month is two monthly schedules: installed versions stop a chain whose repeat type they do not know, so a type
 * of its own would never pay again on them.
 */
export function paySchedules(pattern: PayPattern, next: Date, zone: LedgerZone): PaySchedule[] {
    if (pattern.kind === "weekly" || pattern.kind === "fortnightly") {
        const coefficient = pattern.kind === "fortnightly" ? 2 : 1;
        return paydaysFrom(pattern, next, 1, zone).map((date) => ({
            anchorDay: null,
            coefficient,
            date,
            type: RECURRING_TYPE.weekly,
        }));
    }
    const days = pattern.kind === "twice" ? pattern.days : [pattern.day];
    return days.flatMap((day) =>
        payDates({ day, kind: "monthly" }, next, 1, zone).map((date) => ({
            anchorDay: day,
            coefficient: 1,
            date,
            type: RECURRING_TYPE.monthly,
        }))
    );
}
