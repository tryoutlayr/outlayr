import { and, count, desc, eq, gte, isNotNull, isNull, lte, max } from "drizzle-orm";
import { useState } from "react";

import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";

import { useLiveQuery } from "./live-query";
import { readNow } from "./use-now";

export const RECENT_CATEGORY_LIMIT = 5;

// Ids only: `useLiveQuery` listens to one table, so a joined name or colour would go stale.
export function recentCategoryIdsQuery(db: Database, income: boolean) {
    return db
        .select({ categoryId: transactions.categoryId })
        .from(transactions)
        .where(and(eq(transactions.income, income), isNotNull(transactions.categoryId), isNull(transactions.deletedAt)))
        .groupBy(transactions.categoryId)
        .orderBy(desc(max(transactions.date)))
        .limit(RECENT_CATEGORY_LIMIT);
}

export function useRecentCategoryIds(db: Database, income: boolean): string[] {
    const rows = useLiveQuery(transactions, () => recentCategoryIdsQuery(db, income), [income]);
    return rows.map((row) => row.categoryId).filter((id): id is string => id != null);
}

const FREQUENT_WINDOW_DAYS = 90;
const DAY_MS = 86_400_000;

/** Most used first, so a chip keeps its place from one entry to the next; the latest use only breaks a tie. */
export function frequentCategoryIdsQuery(db: Database, income: boolean, nowMs: number) {
    const since = new Date(nowMs - FREQUENT_WINDOW_DAYS * DAY_MS);
    return db
        .select({ categoryId: transactions.categoryId })
        .from(transactions)
        .where(
            and(
                eq(transactions.income, income),
                gte(transactions.date, since),
                lte(transactions.date, new Date(nowMs)),
                isNotNull(transactions.categoryId),
                isNull(transactions.deletedAt)
            )
        )
        .groupBy(transactions.categoryId)
        .orderBy(desc(count()), desc(max(transactions.date)));
}

export function useFrequentCategoryIds(db: Database, income: boolean): string[] {
    const [openedAt] = useState(() => readNow());
    const rows = useLiveQuery(transactions, () => frequentCategoryIdsQuery(db, income, openedAt), [income, openedAt]);
    return rows.map((row) => row.categoryId).filter((id): id is string => id != null);
}
