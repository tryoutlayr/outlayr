import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { Database } from "@/db/client";
import { accounts, transactions, transfers } from "@/db/schema";

import { NO_READ, useLiveQuery } from "./live-query";
import type { ReviewRow } from "./review-queue";
import { useDecoratedRows } from "./transactions";
import { LOG_COLUMNS } from "./transactions-core";

/** The live entries behind the ids the server gave, whether or not they still wait for review. */
export function useEntriesById(db: Database, ids: readonly string[]): ReadonlyMap<string, ReviewRow> {
    const rows = useLiveQuery(
        transactions,
        () =>
            ids.length === 0
                ? NO_READ
                : db
                      .select({ ...LOG_COLUMNS, accountId: transactions.accountId })
                      .from(transactions)
                      .where(and(inArray(transactions.id, [...ids]), isNull(transactions.deletedAt))),
        [ids.join(",")]
    );
    return new Map(useDecoratedRows(db, rows).map((row) => [row.id, row]));
}

/** Which of these entries were deleted here, which the server only learns with the next sync. */
export function useDeletedEntryIds(db: Database, ids: readonly string[]): ReadonlySet<string> {
    const rows = useLiveQuery(
        transactions,
        () =>
            ids.length === 0
                ? NO_READ
                : db
                      .select({ id: transactions.id })
                      .from(transactions)
                      .where(and(inArray(transactions.id, [...ids]), isNotNull(transactions.deletedAt))),
        [ids.join(",")]
    );
    return new Set(rows.map((row) => row.id));
}

export interface EmailTransfer {
    fromAmount: number;
    fromCurrency: string;
    fromName: string | null;
    id: string;
    toAmount: number;
    toCurrency: string;
    toName: string | null;
}

export function useEmailTransfers(db: Database, ids: readonly string[]): ReadonlyMap<string, EmailTransfer> {
    const to = alias(accounts, "to_account");
    const rows = useLiveQuery(
        [transfers, accounts],
        () =>
            ids.length === 0
                ? NO_READ
                : db
                      .select({
                          fromAmount: transfers.fromAmount,
                          fromCurrency: transfers.fromCurrency,
                          fromName: accounts.name,
                          id: transfers.id,
                          toAmount: transfers.toAmount,
                          toCurrency: transfers.toCurrency,
                          toName: to.name,
                      })
                      .from(transfers)
                      .leftJoin(accounts, eq(accounts.id, transfers.fromAccountId))
                      .leftJoin(to, eq(to.id, transfers.toAccountId))
                      .where(and(inArray(transfers.id, [...ids]), isNull(transfers.deletedAt))),
        [ids.join(",")]
    );
    return new Map(rows.map((row) => [row.id, row]));
}
