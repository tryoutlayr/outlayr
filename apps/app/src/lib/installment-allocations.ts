import { effectiveAllocations } from "@outlayr/money/installment-books";

import type { LedgerBooks } from "./ledger-books";

export interface FreePayment {
    date: number;
    free: number;
    fromAccountId: string;
    toAmount: number;
    transferId: string;
}

/** Live, untagged transfers into the plan's account that still have money no allocation claimed. */
export function freePayments(books: LedgerBooks, planId: string, now: number): FreePayment[] {
    const plan = books.installmentPlans.find((row) => row.localId === planId && row.deletedAt === null);
    const account = plan && books.accounts.find((row) => row.localId === plan.accountId && row.deletedAt === null);
    if (!plan || !account) {
        return [];
    }
    const { freeByTransfer } = effectiveAllocations(books);
    const purchase = books.transactions.find((row) => row.localId === plan.transactionId && row.deletedAt === null);
    return books.transfers
        .flatMap((row): FreePayment[] => {
            const free = freeByTransfer.get(row.localId) ?? 0;
            const eligible =
                row.deletedAt === null &&
                (row.installmentPlanId ?? null) === null &&
                row.toAccountId === account.localId &&
                row.toCurrency === account.currency &&
                row.date <= now &&
                free > 0 &&
                (purchase === undefined || row.date >= purchase.date);
            return eligible
                ? [
                      {
                          date: row.date,
                          free,
                          fromAccountId: row.fromAccountId,
                          toAmount: row.toAmount,
                          transferId: row.localId,
                      },
                  ]
                : [];
        })
        .toSorted((a, b) => b.date - a.date || a.transferId.localeCompare(b.transferId, "en"));
}
