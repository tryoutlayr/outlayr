import type { CurrencyEntry } from "@outlayr/money/currency-totals";
import { anchorDayOf, landingDate, nextDateInZone } from "@outlayr/money/recurrence";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

export const WEEK_AHEAD_DAYS = 7;

export function upcomingBoundary(from: Date, days: number, zone = DEVICE_ZONE): Date {
    const calendar = zonedCalendar(zone);
    // Preserve device behavior, but don't carry a skipped midnight into the next ledger day.
    return zone.timeZone === null
        ? calendar.addDays(calendar.startOfDay(from), days)
        : new Date(calendar.addLocalDays(from.getTime(), days));
}

export interface MonthGroup<T> {
    month: Date;
    rows: T[];
}

export function groupByMonth<T>(rows: readonly T[], dateOf: (row: T) => Date, zone = DEVICE_ZONE): MonthGroup<T>[] {
    const groups: MonthGroup<T>[] = [];
    for (const row of rows) {
        const month = zonedCalendar(zone).firstOfMonth(dateOf(row));
        const last = groups.at(-1);
        if (last?.month.getTime() === month.getTime()) {
            last.rows.push(row);
        } else {
            groups.push({ month, rows: [row] });
        }
    }
    return groups;
}

interface ScheduleRow extends CurrencyEntry {
    date: Date;
    recurringAnchorDay: number | null;
    recurringCoefficient: number | null;
    recurringEndDate?: Date | null;
    recurringType: number;
}

export function chargesBetween<T extends ScheduleRow>(
    rows: readonly T[],
    now: Date,
    from: Date,
    to: Date,
    zone = DEVICE_ZONE
): T[] {
    return occurrencesBetween(
        rows.filter((row) => !row.income),
        now,
        from,
        to,
        zone
    );
}

/** Income and expenses alike, each occurrence dated where it lands in `[from, to)`. */
export function occurrencesBetween<T extends ScheduleRow>(
    rows: readonly T[],
    now: Date,
    from: Date,
    to: Date,
    zone = DEVICE_ZONE
): T[] {
    const start = from.getTime();
    const end = to.getTime();
    const charges: T[] = [];
    for (const row of rows) {
        const stop =
            row.recurringEndDate == null
                ? end
                : Math.min(end, upcomingBoundary(row.recurringEndDate, 1, zone).getTime());
        let at: Date | null = landingDate(row, now, zone);
        const anchor = anchorDayOf(row, zone);
        while (at !== null && at.getTime() < stop) {
            if (at.getTime() >= start) {
                charges.push({ ...row, date: at });
            }
            const next: Date | null = nextDateInZone(
                zone,
                at,
                row.recurringType,
                row.recurringCoefficient ?? 1,
                anchor
            );
            at = next !== null && next.getTime() > at.getTime() ? next : null;
        }
    }
    return charges;
}

export function chargesInWeekAhead<T extends ScheduleRow>(rows: readonly T[], now: Date, zone = DEVICE_ZONE): T[] {
    return chargesBetween(
        rows,
        now,
        zonedCalendar(zone).startOfDay(now),
        upcomingBoundary(now, WEEK_AHEAD_DAYS, zone),
        zone
    );
}
