import { freePayments } from "@outlayr/money/installment-books";
import type { FreePayment } from "@outlayr/money/installment-books";

import type { LedgerBooks } from "./ledger-books";

/** The payments a saved plan can still be given: into its card, from its purchase on. */
export function freePlanPayments(books: LedgerBooks, planId: string, now: number): FreePayment[] {
    const plan = books.installmentPlans.find((row) => row.localId === planId && row.deletedAt === null);
    const purchase = books.transactions.find((row) => row.localId === plan?.transactionId && row.deletedAt === null);
    return plan
        ? freePayments(books, plan.accountId, { since: purchase?.date ?? Number.NEGATIVE_INFINITY, until: now })
        : [];
}
