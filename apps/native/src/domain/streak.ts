import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

const DAY_MS = 86_400_000;
/** One missed day is forgiven in any stretch of this many. */
const FORGIVEN_EVERY = 7;

/**
 * A calendar day in the ledger's zone, counted from 1 January 1970. Whole numbers, so a day after a clock change is
 * still exactly one more.
 */
export function dayNumber(ms: number, zone: LedgerZone): number {
    return Math.floor((ms + zone.offsetAt(ms)) / DAY_MS);
}

export function dayNumberKey(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Null for a stored key that is not a day. */
export function keyDayNumber(key: string): number | null {
    const ms = Date.parse(`${key}T00:00:00.000Z`);
    return Number.isNaN(ms) ? null : ms / DAY_MS;
}

/** The day's first instant in the ledger's zone. */
export function dayNumberStart(day: number, zone: LedgerZone): Date {
    const date = new Date(day * DAY_MS);
    return zonedCalendar(zone).at(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export interface StreakInput {
    /** Days with a live entry. Any order, repeats allowed. */
    entryDays: readonly number[];
    /** Days confirmed as "Nothing spent". */
    nothingDays: readonly number[];
    today: number;
}

export interface Streak {
    /** Zero when nothing is running. */
    current: number;
    /** The first day of the current streak. */
    since: number | null;
    best: number;
    /** The day that counted last took the current streak past an earlier best. */
    record: boolean;
    /** Missed days that a later day kept in a streak. */
    covered: ReadonlySet<number>;
    today: "entries" | "nothing" | "open";
}

export function streakOf({ entryDays, nothingDays, today }: StreakInput): Streak {
    const entries = new Set(entryDays);
    const nothing = new Set(nothingDays);
    const counted = [...entries.union(nothing)].filter((day) => day <= today).sort((a, b) => a - b);

    const covered = new Set<number>();
    let lastCovered = Number.NEGATIVE_INFINITY;
    let start = Number.NaN;
    let last = Number.NaN;
    let total = 0;
    let totalBefore = 0;
    let earlierBest = 0;
    const forgives = (missed: number) => missed - lastCovered >= FORGIVEN_EVERY;

    for (const day of counted) {
        const gap = day - last - 1;
        if (gap === 0 || (gap === 1 && forgives(last + 1))) {
            if (gap === 1) {
                lastCovered = last + 1;
                covered.add(lastCovered);
            }
            totalBefore = total;
            total = day - start + 1;
        } else {
            earlierBest = Math.max(earlierBest, total);
            start = day;
            total = 1;
            totalBefore = 0;
        }
        last = day;
    }

    // Today is still open, so only the full days since the last one that counted are missed.
    const missed = today - last - 1;
    const running = missed <= 0 || (missed === 1 && forgives(last + 1));
    let state: Streak["today"] = "open";
    if (entries.has(today)) {
        state = "entries";
    } else if (nothing.has(today)) {
        state = "nothing";
    }
    return {
        best: Math.max(earlierBest, total),
        covered,
        current: running ? total : 0,
        record: running && earlierBest > 0 && total > earlierBest && totalBefore <= earlierBest,
        since: running ? start : null,
        today: state,
    };
}

export type StreakLabel =
    | { kind: "best"; count: number }
    | { kind: "fresh"; best: number; count: number }
    | { kind: "record"; count: number }
    | { kind: "running"; count: number };

/** What the Log says beside Today, or null when no day ever counted. */
export function streakLabel({ best, current, record }: Streak): StreakLabel | null {
    if (best === 0) {
        return null;
    }
    if (current === 0) {
        return { count: best, kind: "best" };
    }
    if (record) {
        return { count: current, kind: "record" };
    }
    return current === 1 && best > 1 ? { best, count: current, kind: "fresh" } : { count: current, kind: "running" };
}
