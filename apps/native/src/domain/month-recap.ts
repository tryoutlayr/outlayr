import { decimalsFor } from "@outlayr/money/currency";
import { countedLedger, countedParts } from "@outlayr/money/installments-by-month";
import type { SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import { roundMoney } from "@outlayr/money/round";
import type { PartsByEntry } from "@outlayr/money/split";
import { valueDatedRowsIn } from "@outlayr/money/valuation";
import type { DatedValuable, RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { aggregateInsightsWindows, categoryMovers, DEFAULT_INSIGHTS_CALENDAR } from "@/domain/insights";
import type { CategoryBreakdownEntry, CategoryMeta, CategoryMover, InsightsContribution } from "@/domain/insights";
import type { Language } from "@/i18n/languages";

import { loggedDays } from "./month-days";

const TOP_CATEGORY_LIMIT = 4;

export interface RecapRow extends DatedValuable {
    categoryId: string | null;
    id: string;
    income: boolean;
    parentId: string | null;
}

export interface RecapInput {
    zone?: LedgerZone;
    categoriesById: ReadonlyMap<string, CategoryMeta>;
    language?: Language;
    month: Date;
    now: Date;
    parts: PartsByEntry;
    /** Read from `readStart` of the month before, so older purchases are there for their installments. */
    rows: readonly RecapRow[];
    schedules: SchedulesByPurchase;
    valuation: { displayCurrency: string; rates: RateTable };
}

export interface MonthRecap {
    days: boolean[];
    daysInMonth: number;
    daysLogged: number;
    entries: number;
    /** False when an entry in the month has no rate, so the figures leave it out. */
    exact: boolean;
    inflation: number | null;
    movers: CategoryMover[];
    priorSpent: number;
    /** Nothing logged and nothing counted: an installment falling due counts without an entry. */
    quiet: boolean;
    spent: number;
    spentAtTodayRate: number;
    spentChange: number | null;
    start: Date;
    topCategories: CategoryBreakdownEntry[];
}

export function monthRecap({
    categoriesById,
    language,
    month,
    now,
    parts,
    rows,
    schedules,
    valuation,
    zone = DEVICE_ZONE,
}: RecapInput): MonthRecap {
    const { displayCurrency, rates } = valuation;
    const { firstOfMonth, shiftMonthStart } = zonedCalendar(zone);
    const start = firstOfMonth(month);
    const end = shiftMonthStart(start, 1);
    const startMs = start.getTime();
    const endMs = end.getTime();
    const ref = new Date(Math.min(now.getTime(), endMs - 1));

    const valuedToday = valueDatedRowsIn(
        rows.map((row) => ({ ...row, date: now })),
        displayCurrency,
        rates
    );
    // Only spending is cut by category and installment: entries and logged days stay one per entry logged.
    const { byCategory } = countedLedger(rows, { now }, { parts, schedules }, displayCurrency, rates);
    const exact = !byCategory.some(
        (row) => row.unvalued && row.date.getTime() >= startMs && row.date.getTime() <= ref.getTime()
    );
    const unvaluedIds = new Set(byCategory.filter((row) => row.unvalued).map((row) => row.id));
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
        "month",
        "spent",
        ref,
        0,
        { ...DEFAULT_INSIGHTS_CALENDAR, zone },
        language
    );

    let spentAtTodayRate = 0;
    let foreign = false;
    let missingRate = false;
    let entries = 0;
    const loggedAt: number[] = [];
    const inMonth = (date: Date) => date.getTime() >= startMs && date.getTime() <= ref.getTime();
    for (const [index, row] of rows.entries()) {
        if (inMonth(row.date)) {
            entries += 1;
            loggedAt.push(row.date.getTime());
        }
        if (row.income) {
            continue;
        }
        const today = valuedToday[index] ?? null;
        const whole = { amount: today ?? 0, categoryId: row.categoryId, date: row.date, id: row.id };
        const due = countedParts(whole, [whole], schedules.get(row.id), displayCurrency).filter(({ date }) =>
            inMonth(date)
        );
        if (due.length === 0) {
            continue;
        }
        missingRate ||= unvaluedIds.has(row.id) || today === null;
        spentAtTodayRate = due.reduce((sum, { amount }) => sum + amount, spentAtTodayRate);
        foreign ||= row.currency !== null && row.currency !== displayCurrency;
    }

    const decimals = decimalsFor(displayCurrency);
    const days = loggedDays(start, loggedAt, zone);
    let categoriesTotal = 0;
    for (const entry of aggregate.categories) {
        categoriesTotal += entry.amount;
    }
    const quiet = entries === 0 && !byCategory.some((row) => !row.income && inMonth(row.date));

    return {
        days,
        daysInMonth: days.length,
        daysLogged: days.filter(Boolean).length,
        entries,
        exact,
        inflation: foreign && !missingRate ? roundMoney(spentAtTodayRate - aggregate.spent, decimals) : null,
        movers: categoryMovers(aggregate.categories, aggregate.priorCategories, categoriesTotal),
        priorSpent: aggregate.priorSpent,
        quiet,
        spent: aggregate.spent,
        spentAtTodayRate: roundMoney(spentAtTodayRate, decimals),
        spentChange: aggregate.priorSpent > 0 ? (aggregate.spent - aggregate.priorSpent) / aggregate.priorSpent : null,
        start,
        topCategories: aggregate.categories.slice(0, TOP_CATEGORY_LIMIT),
    };
}
