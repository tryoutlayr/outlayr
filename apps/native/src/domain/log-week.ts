import { microsOf, numberOfMicros } from "@outlayr/money/valuation";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

const WEEK_DAYS = 7;

export interface LogWeekRow {
    /** Signed in the app's convention: income is positive, an expense is negative. */
    amount: number;
    categoryId: string | null;
    date: number;
}

export interface LogWeekDay {
    entries: number;
    /** Null when the day has no expense, or its first expense has no category. */
    firstExpenseCategoryId: string | null;
    start: number;
}

export interface LogWeek {
    /** Positive spending per category, in display currency. Uncategorised spending stays in `spent` only. */
    categoryTotals: ReadonlyMap<string, number>;
    days: LogWeekDay[];
    /** Exclusive. */
    end: number;
    /** Positive spending magnitude, in display currency. */
    spent: number;
    /** Inclusive. */
    start: number;
}

export function logWeek(nowMs: number, zone: LedgerZone, firstWeekday: number, rows: readonly LogWeekRow[]): LogWeek {
    const calendar = zonedCalendar(zone);
    const start = calendar.startOfWeek(new Date(nowMs), firstWeekday);
    const startMs = start.getTime();
    const dayStarts = Array.from({ length: WEEK_DAYS }, (_, offset) =>
        calendar.startOfDay(calendar.addDays(start, offset)).getTime()
    );
    const endMs = calendar.startOfDay(calendar.addDays(start, WEEK_DAYS)).getTime();

    const dayIndex = new Map(dayStarts.map((ms, index) => [calendar.dayKey(ms), index]));
    const days: LogWeekDay[] = dayStarts.map((ms) => ({ entries: 0, firstExpenseCategoryId: null, start: ms }));
    const firstExpenseAt = Array.from({ length: WEEK_DAYS }, () => Number.POSITIVE_INFINITY);

    let spentMicros = 0n;
    const categoryMicros = new Map<string, bigint>();

    for (const row of rows) {
        if (row.date < startMs || row.date >= endMs) {
            continue;
        }
        const index = dayIndex.get(calendar.dayKey(row.date));
        if (index === undefined) {
            continue;
        }
        const day = days[index];
        if (day === undefined) {
            continue;
        }
        day.entries += 1;
        if (row.amount >= 0) {
            continue;
        }
        if (row.date < (firstExpenseAt[index] ?? Number.POSITIVE_INFINITY)) {
            firstExpenseAt[index] = row.date;
            day.firstExpenseCategoryId = row.categoryId;
        }
        const magnitude = microsOf(-row.amount);
        spentMicros += magnitude;
        if (row.categoryId !== null) {
            categoryMicros.set(row.categoryId, (categoryMicros.get(row.categoryId) ?? 0n) + magnitude);
        }
    }

    const categoryTotals = new Map<string, number>();
    for (const [categoryId, micros] of categoryMicros) {
        categoryTotals.set(categoryId, numberOfMicros(micros));
    }

    return {
        categoryTotals,
        days,
        end: endMs,
        spent: numberOfMicros(spentMicros),
        start: startMs,
    };
}
