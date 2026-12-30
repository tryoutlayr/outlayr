import { entryRow } from "@outlayr/money/entry-row";
import type { settleParts } from "@outlayr/money/installment-purchase";
import type { ScheduledInstallment } from "@outlayr/money/installments";
import { zoneCalendar } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import * as Effect from "effect/Effect";

import { ratesLookup } from "./account-writes";
import { allocatedPayment, outsidePayment } from "./installment-writes";
import type { LedgerBooks } from "./ledger-books";
import type { CommitRow } from "./ledger-committer";

export interface PurchaseDraft {
    accountId: string;
    categoryId: string | null;
    categoryName: string | null;
    currency: string;
    name: string;
    /** What was already paid: by transfers the ledger has, and outside it. */
    paid: ReturnType<typeof settleParts>;
    price: number;
    purchasedAt: number;
    /** `dueDate` is the start of the due day in the ledger's zone. */
    schedule: readonly ScheduledInstallment[];
}

/**
 * The rows native's `createOrder` writes when the upfront comes from outside: the charge, the plan, its schedule, and
 * what was already paid. Nothing leaves another account, so a payment the ledger already has is linked, not written.
 */
export function purchaseInInstallments(
    { books, offsetAt }: { books: Pick<LedgerBooks, "exchangeRates">; offsetAt: OffsetAt },
    draft: PurchaseDraft,
    newId: () => string,
    at: number
): CommitRow[] {
    const planId = newId();
    const transactionId = newId();
    const synced = { deletedAt: null, restoredAt: null, updatedAt: at };
    const date = new Date(draft.purchasedAt);
    const entry = Effect.runSync(
        entryRow(
            ratesLookup(books),
            transactionId,
            {
                accountId: draft.accountId,
                amount: draft.price,
                categoryId: draft.categoryId,
                currency: draft.currency,
                date,
                details: null,
                income: false,
                note: draft.name,
            },
            {
                calendar: zoneCalendar(offsetAt),
                categoryName: draft.categoryName,
                currency: draft.currency,
                now: new Date(at),
            }
        )
    );
    return [
        {
            ...synced,
            fields: {
                accountId: entry.accountId,
                amount: entry.amount,
                amountUsd: entry.amountUsd,
                categoryId: entry.categoryId,
                currency: entry.currency,
                customColor: null,
                date: entry.date.getTime(),
                day: entry.day.getTime(),
                details: entry.details,
                emoji: null,
                exchangeRate: entry.exchangeRate,
                exchangeRateType: entry.exchangeRateType,
                icon: null,
                imageColor: null,
                imageKey: null,
                income: false,
                month: entry.month.getTime(),
                note: entry.note,
                onceRecurring: false,
                recurringCoefficient: entry.recurringCoefficient,
                recurringEndDate: null,
                recurringType: entry.recurringType,
            },
            localId: transactionId,
            table: "transactions",
        },
        {
            ...synced,
            fields: { accountId: draft.accountId, dateCreated: at, transactionId },
            localId: planId,
            table: "installmentPlans",
        },
        ...draft.schedule.map((row): CommitRow => ({
            ...synced,
            fields: { amount: row.amount, dueDate: row.dueDate.getTime(), planId, sequence: row.sequence },
            localId: newId(),
            table: "installments",
        })),
        ...draft.paid.outside.map((payment) =>
            outsidePayment(books, { currency: draft.currency, id: planId }, payment, newId(), at)
        ),
        ...draft.paid.linked.map((payment) => allocatedPayment({ id: planId }, payment, newId(), at)),
    ];
}
