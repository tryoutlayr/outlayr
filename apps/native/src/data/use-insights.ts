import { rowsByPart } from "@outlayr/money/split";
import { valueDatedRowsIn } from "@outlayr/money/valuation";
import { and, gte, isNull, lte, min } from "drizzle-orm";

import type { Database } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import {
    aggregateInsightsWindows,
    categoryMovers,
    elapsedSlots,
    offsetForDate,
    periodTotal,
    windowEnd,
    windowLabel,
    windowShortLabel,
    windowStart,
    withCategoryDeltas,
} from "@/domain/insights";
import type {
    CategoryBreakdownEntry,
    CategoryMeta,
    CategoryMover,
    InsightsBucket,
    InsightsCalendar,
    InsightsContribution,
    InsightsMeasure,
    InsightsPeriod,
} from "@/domain/insights";
import { useLanguage } from "@/i18n/context";

import { useMeta } from "./app-meta";
import { useLedgerZone } from "./ledger-zone";
import { useLiveQuery } from "./live-query";
import { useParts } from "./splits";
import { useValuation } from "./use-valuation";

export interface UseInsightsResult {
    atCurrent: boolean;
    atEarliest: boolean;
    breakdown: CategoryBreakdownEntry[];
    buckets: InsightsBucket[];
    calendar: Required<InsightsCalendar>;
    categoriesById: Map<string, CategoryMeta>;
    end: Date;
    /** One row per entry, whole and valued: counts and category-blind sums read these. */
    entries: InsightsContribution[];
    /** False when an entry in the viewed window has no rate, so the figures leave it out. */
    exact: boolean;
    /** The empty state turns on this, not on the window being empty. */
    hasHistory: boolean;
    income: number;
    label: string;
    measureAverage: number;
    movers: CategoryMover[];
    net: number;
    netAverage: number;
    nextLabel: string;
    prevLabel: string;
    priorLabel: string;
    priorMeasure: number;
    priorNet: number;
    rows: InsightsContribution[];
    spent: number;
    start: Date;
    total: number;
}

// The compiler can reuse a hook result across the query and aggregation without dropping the window caches.
export function useInsightsCalendar(db: Database) {
    return {
        firstDayOfMonth: useMeta(db, "firstDayOfMonth"),
        firstWeekday: useMeta(db, "firstWeekday"),
        zone: useLedgerZone(db),
    };
}

export function useInsights(
    db: Database,
    nowMs: number,
    period: InsightsPeriod,
    measure: InsightsMeasure,
    offset = 0
): UseInsightsResult {
    const calendar = useInsightsCalendar(db);
    // Passed explicitly: a cached result would freeze a `runtimeLanguage()` default on the previous language.
    const { language } = useLanguage();

    const queryStart = windowStart(period, new Date(nowMs), offset - 1, calendar);

    const txData = useLiveQuery(
        transactions,
        () =>
            db
                .select({
                    amount: transactions.amount,
                    amountUsd: transactions.amountUsd,
                    categoryId: transactions.categoryId,
                    currency: transactions.currency,
                    date: transactions.date,
                    exchangeRate: transactions.exchangeRate,
                    exchangeRateType: transactions.exchangeRateType,
                    id: transactions.id,
                    income: transactions.income,
                })
                .from(transactions)
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        gte(transactions.date, queryStart),
                        lte(transactions.date, new Date(nowMs))
                    )
                ),
        [nowMs, queryStart.getTime()],
        nowMs
    );

    // Its own aggregate: the loaded set is two windows wide and cannot know where history begins.
    const earliestData = useLiveQuery(transactions, () =>
        db
            .select({ earliest: min(transactions.date) })
            .from(transactions)
            .where(isNull(transactions.deletedAt))
    );

    const catData = useLiveQuery(categories, () => db.select().from(categories).where(isNull(categories.deletedAt)));

    const { displayCurrency, rates } = useValuation(db);

    const categoriesById = new Map<string, CategoryMeta>();
    for (const category of catData) {
        categoriesById.set(category.id, {
            color: category.color,
            emoji: category.emoji,
            icon: category.icon,
            id: category.id,
            income: category.income,
            name: category.name,
            parentId: category.parentId,
        });
    }
    // parentId comes from this map, not a join: `useLiveQuery` only invalidates on its watched table, so a joined
    // parentId would survive a re-parent and bucket spend under the old parent.
    const parts = useParts(db, categoriesById);
    const values = valueDatedRowsIn(txData, displayCurrency, rates);
    const entries: InsightsContribution[] = txData.map((row, index) => {
        const value = values[index] ?? null;
        return {
            // `amount` is the valued amount from here down, not the row's stored one.
            amount: value ?? 0,
            categoryId: row.categoryId,
            date: row.date,
            income: row.income,
            parentId: row.categoryId ? (categoriesById.get(row.categoryId)?.parentId ?? null) : null,
            unvalued: value === null,
        };
    });
    const rows: InsightsContribution[] = rowsByPart(
        txData.map((row, index) => {
            const value = values[index] ?? null;
            return { ...row, amount: value ?? 0, unvalued: value === null };
        }),
        parts,
        (row) => row.id
    ).map((row) => ({
        amount: row.amount,
        categoryId: row.categoryId,
        date: row.date,
        income: row.income,
        parentId: row.categoryId ? (categoriesById.get(row.categoryId)?.parentId ?? null) : null,
        unvalued: row.unvalued,
    }));
    const now = new Date(nowMs);
    const start = windowStart(period, now, offset, calendar);
    const end = windowEnd(period, now, offset, calendar);
    const exact = !entries.some((entry) => entry.unvalued && entry.date >= start && entry.date < end);
    const windowsOf = (from: readonly InsightsContribution[]) =>
        aggregateInsightsWindows(from, categoriesById, period, measure, now, offset, calendar, language);
    // Summing parts drifts by a float: 2.51 + 7.55 is over 10.06, enough to tip an even month into overspent.
    const { buckets, income, priorExact, priorIncome, priorSpent, spent } = windowsOf(entries);
    const { categories: composition, priorCategories: priorComposition } = windowsOf(rows);
    const total = periodTotal(buckets);
    const net = income - spent;
    const divisor = elapsedSlots(period, now, offset, calendar);

    // SQLite returns `min()` as the stored integer (timestamp_ms), or null on an empty table.
    const earliestRaw = earliestData[0]?.earliest ?? null;
    const earliest = earliestRaw == null ? null : new Date(Number(earliestRaw));
    const minOffset = earliest ? Math.min(0, offsetForDate(period, earliest, now, calendar)) : 0;

    let compositionTotal = 0;
    for (const item of composition) {
        compositionTotal += item.amount;
    }

    return {
        atCurrent: offset >= 0,
        atEarliest: offset <= minOffset,
        breakdown: withCategoryDeltas(composition, priorComposition),
        buckets,
        calendar,
        categoriesById,
        end,
        entries,
        exact,
        hasHistory: earliest != null,
        income,
        label: windowLabel(period, offset, now, calendar, language),
        measureAverage: total / divisor,
        movers: categoryMovers(composition, priorComposition, compositionTotal),
        net,
        netAverage: Math.abs(net) / divisor,
        nextLabel: windowShortLabel(period, offset + 1, now, calendar, language),
        prevLabel: windowShortLabel(period, offset - 1, now, calendar, language),
        priorLabel: windowLabel(period, offset - 1, now, calendar, language),
        priorMeasure: measure === "income" ? priorIncome : priorSpent,
        priorNet: priorExact.income && priorExact.spent ? priorIncome - priorSpent : 0,
        rows,
        spent,
        start,
        total,
    };
}
