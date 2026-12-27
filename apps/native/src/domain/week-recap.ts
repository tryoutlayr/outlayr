import { countedLedger } from "@outlayr/money/installments-by-month";
import type { SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import type { PartsByEntry } from "@outlayr/money/split";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { aggregateInsightsWindows, categoryMovers, DEFAULT_INSIGHTS_CALENDAR } from "@/domain/insights";
import type { CategoryMeta, CategoryMover, InsightsContribution } from "@/domain/insights";
import type { Language } from "@/i18n/languages";

import { addLocalDays, localDayKey } from "./local-day";
import type { RecapRow } from "./month-recap";

const WEEK_DAYS = 7;

export interface WeekRecapInput {
    zone?: LedgerZone;
    categoriesById: ReadonlyMap<string, CategoryMeta>;
    firstWeekday: number;
    language?: Language;
    now: Date;
    parts: PartsByEntry;
    /** Read from `readStart` of the week before, so older purchases are there for their installments. */
    rows: readonly RecapRow[];
    schedules: SchedulesByPurchase;
    valuation: { displayCurrency: string; rates: RateTable };
    week: Date;
}

export interface WeekRecap {
    daily: number[];
    days: boolean[];
    daysLogged: number;
    entries: number;
    /** False when an entry in the week has no rate, so the figures leave it out. */
    exact: boolean;
    movers: CategoryMover[];
    priorEntries: number;
    priorSpent: number;
    /** Nothing logged and nothing counted: an installment falling due counts without an entry. */
    quiet: boolean;
    spent: number;
    spentChange: number | null;
    start: Date;
    topCategory: { amount: number; name: string } | null;
}

export function weekRecap({
    categoriesById,
    firstWeekday,
    language,
    now,
    parts,
    rows,
    schedules,
    valuation,
    week,
    zone = DEVICE_ZONE,
}: WeekRecapInput): WeekRecap {
    const { displayCurrency, rates } = valuation;
    const { startOfWeek, addDays, startOfDay } = zonedCalendar(zone);
    const start = startOfWeek(week, firstWeekday);
    // Where midnight is skipped for DST the week starts at 01:00; re-cut neighbours at their own midnight.
    const endMs = startOfDay(addDays(start, WEEK_DAYS)).getTime();
    const startMs = start.getTime();
    const ref = new Date(Math.min(now.getTime(), endMs - 1));
    const priorStartMs = startOfDay(addDays(start, -WEEK_DAYS)).getTime();

    // Only spending is cut by category and installment: entries and logged days stay one per entry logged.
    const { byCategory } = countedLedger(rows, { now }, { parts, schedules }, displayCurrency, rates);
    const exact = !byCategory.some(
        (row) => row.unvalued && row.date.getTime() >= startMs && row.date.getTime() <= ref.getTime()
    );
    const contributions: InsightsContribution[] = byCategory.map((row) => ({
        amount: row.amount,
        categoryId: row.categoryId,
        date: row.date,
        income: row.income,
        parentId: row.categoryId ? (categoriesById.get(row.categoryId)?.parentId ?? null) : null,
        unvalued: row.unvalued,
    }));
    const aggregate = aggregateInsightsWindows(
        contributions,
        categoriesById,
        "week",
        "spent",
        ref,
        0,
        { ...DEFAULT_INSIGHTS_CALENDAR, firstWeekday, zone },
        language
    );

    let entries = 0;
    let priorEntries = 0;
    const logged: number[] = [];
    for (const row of rows) {
        const at = row.date.getTime();
        if (at >= startMs && at <= ref.getTime()) {
            entries += 1;
            logged.push(at);
        } else if (at >= priorStartMs && at < startMs) {
            priorEntries += 1;
        }
    }

    const loggedKeys = new Set(logged.map((ms) => localDayKey(ms, zone)));
    const days = Array.from({ length: WEEK_DAYS }, (_, offset) =>
        loggedKeys.has(localDayKey(addLocalDays(startMs, offset, zone), zone))
    );

    let categoriesTotal = 0;
    for (const entry of aggregate.categories) {
        categoriesTotal += entry.amount;
    }
    const [top] = aggregate.categories;
    const quiet =
        entries === 0 &&
        !byCategory.some((row) => !row.income && row.date.getTime() >= startMs && row.date.getTime() <= ref.getTime());

    return {
        daily: aggregate.buckets.map((bucket) => bucket.value),
        days,
        daysLogged: days.filter(Boolean).length,
        entries,
        exact,
        movers: categoryMovers(aggregate.categories, aggregate.priorCategories, categoriesTotal),
        priorEntries: aggregate.priorExact.spent ? priorEntries : 0,
        priorSpent: aggregate.priorSpent,
        quiet,
        spent: aggregate.spent,
        spentChange: aggregate.priorSpent > 0 ? (aggregate.spent - aggregate.priorSpent) / aggregate.priorSpent : null,
        start,
        topCategory: top === undefined ? null : { amount: top.amount, name: top.name },
    };
}
