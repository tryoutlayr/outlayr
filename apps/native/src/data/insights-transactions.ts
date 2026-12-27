import { readStart } from "@outlayr/money/installments-by-month";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";

import type { Database } from "@/db/client";
import { transactionSplits, transactions, transfers } from "@/db/schema";

import { useCategoryMeta } from "./categories";
import { cutInstallmentRows } from "./installment-rows";
import type { InstallmentRow } from "./installment-rows";
import { useSchedules } from "./installment-schedules";
import { useLiveQuery } from "./live-query";
import { useParts } from "./splits";
import { categoryScopedRows, partInScope } from "./splits-core";
import { useDecoratedRows } from "./transactions";
import { lentInTransfers, unsentInOutbox } from "./transactions-core";
import { useValuation } from "./use-valuation";

export interface WindowTransactionsQuery {
    /** A top-level category and its children; `null` keeps all. */
    categoryId?: string | null;
    /** Exclusive, and clamped to `nowMs` so the future never shows. */
    end: Date;
    income?: boolean | null;
    nowMs: number;
    start: Date;
}

// Categories resolve through {@link useCategoryMeta}, not a join: `useLiveQuery` only invalidates on the table it
// watches, so a joined category would stay stale after a rename or re-parent.
export function useWindowTransactions(db: Database, query: WindowTransactionsQuery | null): InstallmentRow[] {
    const schedules = useSchedules(db);
    const { displayCurrency, rates } = useValuation(db);
    const categoryMeta = useCategoryMeta(db);

    const startMs = query?.start.getTime() ?? 0;
    const endMs = query?.end.getTime() ?? 0;
    const nowMs = query?.nowMs ?? 0;
    const from = query ? readStart(query.start, schedules) : null;
    const fromMs = from ? from.getTime() : startMs;
    const income = query?.income ?? null;
    const categoryId = query?.categoryId ?? null;
    const enabled = query != null;

    let contributingIds: string[] | null = null;
    if (categoryId) {
        contributingIds = [categoryId];
        for (const [id, meta] of categoryMeta) {
            if (meta.parentId === categoryId) {
                contributingIds.push(id);
            }
        }
    }

    const contributingKey = contributingIds?.join(",") ?? "";
    const parts = useParts(db, categoryMeta);

    const data = useLiveQuery(
        [transactions, transactionSplits, transfers],
        () => {
            const base = () =>
                db
                    .select({
                        ...getTableColumns(transactions),
                        lent: lentInTransfers(transactions.id),
                        unsent: unsentInOutbox("transactions", transactions.id),
                    })
                    .from(transactions);
            if (!enabled) {
                return base().where(eq(transactions.id, "")).limit(0);
            }
            return base()
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        gte(transactions.date, new Date(fromMs)),
                        lt(transactions.date, new Date(endMs)),
                        lte(transactions.date, new Date(nowMs)),
                        income == null ? undefined : eq(transactions.income, income),
                        contributingIds
                            ? or(inArray(transactions.categoryId, contributingIds), partInScope(db, contributingIds))
                            : undefined
                    )
                )
                .orderBy(desc(transactions.date), asc(transactions.feeForId));
        },
        [enabled, fromMs, endMs, nowMs, income, contributingKey],
        nowMs
    );

    const rows = useDecoratedRows(db, contributingIds ? categoryScopedRows(data, parts, contributingIds) : data);
    if (!query) {
        return [];
    }
    return cutInstallmentRows(
        rows,
        schedules,
        { endInclusive: false, endMs, maxMs: nowMs, startMs },
        displayCurrency,
        rates
    );
}
