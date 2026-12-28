import { inArray } from "drizzle-orm";

import type { Database } from "@/db/client";
import { accounts, transactions, transfers } from "@/db/schema";

import { useLiveQuery } from "./live-query";

export interface SavedRow {
    deleted: boolean;
    /** Null for an account, whose balance moves on. A null `currency` is the ledger's own. */
    money: { amount: number; currency: string | null } | null;
    /** Empty for a transfer. */
    name: string;
}

/** What the entries, transfers and accounts a chat saved are today, by id. Rows of other tables are not in it. */
export function useOriSavedRows(db: Database, rowIds: readonly string[]): ReadonlyMap<string, SavedRow> {
    const ids = [...rowIds];
    const key = ids.join(",");
    const entries = useLiveQuery(
        transactions,
        () =>
            db
                .select({
                    amount: transactions.amount,
                    currency: transactions.currency,
                    deletedAt: transactions.deletedAt,
                    id: transactions.id,
                    name: transactions.note,
                })
                .from(transactions)
                .where(inArray(transactions.id, ids)),
        [db, key]
    );
    const moves = useLiveQuery(
        transfers,
        () =>
            db
                .select({
                    amount: transfers.fromAmount,
                    currency: transfers.fromCurrency,
                    deletedAt: transfers.deletedAt,
                    id: transfers.id,
                })
                .from(transfers)
                .where(inArray(transfers.id, ids)),
        [db, key]
    );
    const opened = useLiveQuery(
        accounts,
        () =>
            db
                .select({ deletedAt: accounts.deletedAt, id: accounts.id, name: accounts.name })
                .from(accounts)
                .where(inArray(accounts.id, ids)),
        [db, key]
    );
    const rows = [
        ...entries.map(({ amount, currency, ...row }) => ({ ...row, money: { amount, currency } })),
        ...moves.map(({ amount, currency, ...row }) => ({ ...row, money: { amount, currency }, name: "" })),
        ...opened.map((row) => ({ ...row, money: null })),
    ];
    return new Map(
        rows.map(({ deletedAt, id, money, name }) => [id, { deleted: deletedAt !== null, money, name: name.trim() }])
    );
}
