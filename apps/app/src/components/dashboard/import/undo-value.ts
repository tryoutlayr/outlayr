import { deletionPlan } from "@outlayr/money/entry-deletion";

import { balanceRows } from "@/components/dashboard/accounts/model";
import { planBooks } from "@/lib/account-writes";
import { undoAppImportRows } from "@/lib/app-import/writes";
import type { AppImportResult } from "@/lib/app-import/writes";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { undoRows } from "@/lib/import-writes";

import type { ImportRecord } from "./store";

/**
 * What the account balance loses when the undo removes these rows and everything their deletion plan takes with
 * them, such as a linked fee or transfer leg. It reads the same rows `accountBalances` counts, so a future-dated row
 * was never there and a foreign row leaves at the day's rate, not face value.
 */
export function removedValue(ledger: Ledger, accountId: string, ids: Iterable<string>): number {
    const gone = deletionPlan(planBooks(ledger.books), ids);
    const removed = new Set([...gone.transactions, ...gone.transfers, ...gone.outsidePayments]);
    return balanceRows(ledger, accountId)
        .filter((row) => removed.has(row.localId))
        .reduce((sum, row) => sum + (row.signed ?? 0), 0);
}

export const balanceAfterRemoval = (balance: number, removed: number) => balance - removed;

export function undoPlan(
    ledger: Ledger,
    record: Pick<ImportRecord, "createdAccountIds" | "createdCategoryIds" | "entryIds">,
    kept: AppImportResult | null,
    at: number
) {
    const plan = kept
        ? undoAppImportRows(ledger, kept, at)
        : undoRows(
              ledger.books,
              {
                  accountIds: record.createdAccountIds,
                  categoryIds: record.createdCategoryIds,
                  entryIds: record.entryIds,
              },
              at
          );
    // The original destination can be stale after an edit. A transfer has two sides.
    const ids = new Set(
        plan.rows.flatMap((row) =>
            row.deletedAt !== null && (row.table === "transactions" || row.table === "transfers") ? [row.localId] : []
        )
    );
    const destinations = new Set(
        ledger.books.transactions.flatMap((row) =>
            row.deletedAt === null && ids.has(row.localId) ? [row.accountId] : []
        )
    );
    const [id] = destinations;
    const multiple =
        destinations.size !== 1 || ledger.books.transfers.some((row) => row.deletedAt === null && ids.has(row.localId));
    const account = multiple
        ? undefined
        : ledger.books.accounts.find((row) => row.deletedAt === null && row.localId === id);
    return { ...plan, account, ids };
}
