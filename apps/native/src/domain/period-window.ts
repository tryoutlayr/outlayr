import { wall } from "@outlayr/money/ledger-zone";
import { DEVICE_ZONE, zonedCalendar, resolveWall } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { LogPeriod } from "@/data/log-totals";

type ComparedPeriod = Exclude<LogPeriod, "all">;

export interface PeriodWindow {
    end: Date;
    start: Date;
}

// `addMonths` overflows: 31 March minus a month is 3 March, so a short month ends on its last day instead.
function monthsBack(date: Date, months: number, zone: LedgerZone): Date {
    if (zone.timeZone !== null) {
        const target = wall(date.getTime(), zone.offsetAt(date.getTime()));
        const day = target.getUTCDate();
        target.setUTCMonth(target.getUTCMonth() - months);
        if (target.getUTCDate() !== day) {
            target.setUTCDate(0);
        }
        return resolveWall(target.getTime(), zone.offsetAt);
    }
    const { addMonths } = zonedCalendar(zone);
    const shifted = addMonths(date, -months);
    if (shifted.getDate() !== date.getDate()) {
        shifted.setDate(0);
    }
    return shifted;
}

function stepBack(period: ComparedPeriod, date: Date, zone: LedgerZone): Date {
    const { addDays } = zonedCalendar(zone);
    switch (period) {
        case "day": {
            return addDays(date, -1);
        }
        case "week": {
            return addDays(date, -7);
        }
        case "month": {
            return monthsBack(date, 1, zone);
        }
        case "year": {
            return monthsBack(date, 12, zone);
        }
        default: {
            return period satisfies never;
        }
    }
}

/** The previous period cut as far in as this one has run, so a Wednesday compares with last Wednesday. */
export function previousPeriodWindow(period: ComparedPeriod, start: Date, now: Date, zone = DEVICE_ZONE): PeriodWindow {
    // Calendar steps, not elapsed time, so a DST change keeps the clock time.
    const previous = stepBack(period, start, zone);
    return {
        end: stepBack(period, now, zone),
        start: zone.timeZone === null ? previous : zonedCalendar(zone).startOfDay(previous),
    };
}
