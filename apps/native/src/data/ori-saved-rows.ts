import { inArray } from "drizzle-orm";

import type { Database } from "@/db/client";
import { transactions, transfers } from "@/db/schema";

import { useLiveQuery } from "./live-query";

export interface SavedRow {
    amount: number;
    /** Null for the ledger's own. */
    currency: string | null;
    deleted: boolean;
    /** Empty for a transfer. */
    name: string;
}

/** What the entries and transfers a chat saved are today, by id. Rows of other tables are not in it. */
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
    return new Map(
        [...entries, ...moves.map((move) => ({ ...move, name: "" }))].map(
            ({ amount, currency, deletedAt, id, name }) => [
                id,
                { amount, currency, deleted: deletedAt !== null, name: name.trim() },
            ]
        )
    );
}
