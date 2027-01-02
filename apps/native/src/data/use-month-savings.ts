import { limitQuotes } from "@outlayr/money/valuation";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, count, getTableColumns, gte, isNull, lt } from "drizzle-orm";

import { useLedgerZone } from "@/data/ledger-zone";
import type { Database } from "@/db/client";
import { budgets, mainBudget, transactions } from "@/db/schema";
import { monthSavings, savingsReadStart, YEAR_MONTHS, yearSavings } from "@/domain/month-savings";
import type { MonthSavings, MonthSavingsInput, SavingsBudget, YearSavings } from "@/domain/month-savings";
import { translateNow } from "@/i18n/runtime";

import { useGlobalCurrency } from "./app-meta";
import { useExpenseContributions } from "./budgets";
import { useCategoryMeta } from "./categories";
import { useLiveQuery, useLiveValue } from "./live-query";
import { useValuationIn } from "./use-valuation";

function useSavingsInput(
    db: Database,
    nowMs: number,
    firstMonth: Date,
    zone: LedgerZone
): Omit<MonthSavingsInput, "month"> {
    const categoryMeta = useCategoryMeta(db);
    const categoryRows = useLiveQuery(budgets, () =>
        db.select(getTableColumns(budgets)).from(budgets).where(isNull(budgets.deletedAt))
    );
    const [overallRow] = useLiveQuery(mainBudget, () =>
        db.select().from(mainBudget).where(isNull(mainBudget.deletedAt)).limit(1)
    );
    const stored = overallRow ? [...categoryRows, overallRow] : categoryRows;
    const contributions = useExpenseContributions(db, nowMs, savingsReadStart(firstMonth, stored, zone).getTime());

    const categoryNames = new Map<string, string>();
    for (const [id, meta] of categoryMeta) {
        if (meta.name) {
            categoryNames.set(id, meta.name);
        }
    }
    const budgetList: SavingsBudget[] = categoryRows.map((row) => {
        const meta = row.categoryId ? categoryMeta.get(row.categoryId) : undefined;
        return {
            ...row,
            name: row.name?.trim() || meta?.name || "Budget",
            overall: false,
            parentId: meta?.parentId ?? null,
        };
    });
    if (overallRow) {
        budgetList.push({
            ...overallRow,
            categoryId: null,
            name: overallRow.name?.trim() || translateNow("budgets.scope.everything"),
            overall: true,
            parentId: null,
        });
    }

    const valuation = useValuationIn(db, useGlobalCurrency(db), limitQuotes(budgetList));
    return { budgets: budgetList, categoryNames, contributions, now: new Date(nowMs), valuation, zone };
}

export function useMonthSavings(db: Database, nowMs: number, month: Date): MonthSavings {
    const zone = useLedgerZone(db);
    return monthSavings({ ...useSavingsInput(db, nowMs, month, zone), month });
}

export interface YearSummary extends YearSavings {
    entries: number;
}

export function useYearSavings(db: Database, nowMs: number): YearSummary {
    const zone = useLedgerZone(db);
    const { shiftMonthStart, firstOfMonth } = zonedCalendar(zone);
    const year = yearSavings(
        useSavingsInput(db, nowMs, shiftMonthStart(firstOfMonth(new Date(nowMs)), -YEAR_MONTHS), zone)
    );
    const fromMs = year.from.getTime();
    const untilMs = shiftMonthStart(year.to, 1).getTime();
    const entries = useLiveValue(
        transactions,
        () =>
            db
                .select({ total: count() })
                .from(transactions)
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        gte(transactions.date, new Date(fromMs)),
                        lt(transactions.date, new Date(untilMs))
                    )
                ),
        (rows) => rows[0]?.total ?? 0,
        [db, fromMs, untilMs]
    );
    return { ...year, entries };
}
