import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";

import { useLiveQuery, useLiveValue } from "./live-query";
import type { TransactionWithCategory } from "./transactions";
import { useDecoratedRows } from "./transactions";
import { reviewCountQuery, reviewQueueQuery } from "./transactions-core";

export type ReviewRow = TransactionWithCategory & { accountId: string | null };

/** Bank and auto-log entries nobody has confirmed yet, newest first. */
export function useReviewQueue(db: Database): ReviewRow[] {
    return useDecoratedRows(
        db,
        useLiveQuery(transactions, () => reviewQueueQuery(db))
    );
}

/** `except` holds the entries something else already stands in for. */
export function useReviewCount(db: Database, except: readonly string[]): number {
    return useLiveValue(
        transactions,
        () => reviewCountQuery(db, except),
        (rows) => rows[0]?.waiting ?? 0,
        [except.join(",")]
    );
}
