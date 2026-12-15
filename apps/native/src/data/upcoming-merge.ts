import { currencyTotals } from "@outlayr/money/currency-totals";
import type { CurrencyBucket } from "@outlayr/money/currency-totals";
import { landingDate } from "@outlayr/money/recurrence";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { chargesBetween } from "@/domain/upcoming";

import type { DuePayment } from "./due-payments";
import { dueBetween } from "./due-payments";
import type { TransactionWithCategory } from "./transactions";

export type UpcomingEntry =
    | { date: Date; id: string; kind: "due"; due: DuePayment }
    | { date: Date; id: string; kind: "transaction"; transaction: TransactionWithCategory };

export interface MergeUpcomingOptions {
    expensesOnly?: boolean;
    zone?: LedgerZone;
    /** Inclusive. */
    from?: Date;
    /** Exclusive. */
    to?: Date;
}

function payable(transaction: TransactionWithCategory, expensesOnly: boolean): boolean {
    if (!expensesOnly) {
        return true;
    }
    // A transfer that pays a card would be counted a second time by the card's own due.
    return !transaction.income && transaction.transferId === null;
}

/** Drops a purchase or a cuota row a due already stands for, so one payment is not counted twice. */
export function transactionsWithoutDues(
    transactions: readonly TransactionWithCategory[],
    dues: readonly DuePayment[]
): TransactionWithCategory[] {
    const purchases = new Set(
        dues.flatMap((due) => (due.kind === "cuota" && due.purchase !== null ? [due.purchase.id] : []))
    );
    return transactions.filter((transaction) => transaction.installmentId === null && !purchases.has(transaction.id));
}

/** Transactions and dues in one list, each at the date a person would see, soonest first. */
export function mergeUpcoming(
    transactions: readonly TransactionWithCategory[],
    dues: readonly DuePayment[],
    now: Date,
    { expensesOnly = false, from, to, zone = DEVICE_ZONE }: MergeUpcomingOptions = {}
): UpcomingEntry[] {
    const start = from?.getTime() ?? Number.NEGATIVE_INFINITY;
    const end = to?.getTime() ?? Number.POSITIVE_INFINITY;
    const entries: UpcomingEntry[] = [];
    const candidates = expensesOnly ? transactionsWithoutDues(transactions, dues) : transactions;
    for (const transaction of candidates) {
        if (!payable(transaction, expensesOnly)) {
            continue;
        }
        const date = landingDate(transaction, now, zone);
        if (date.getTime() < start || date.getTime() >= end) {
            continue;
        }
        entries.push({ date, id: transaction.id, kind: "transaction", transaction });
    }
    for (const due of dues) {
        if (due.dueOn.getTime() < start || due.dueOn.getTime() >= end) {
            continue;
        }
        entries.push({ date: due.dueOn, due, id: due.id, kind: "due" });
    }
    return entries.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
}

/** The expense total from the start of today through the end of this month, transfers left out. */
export function monthDueTotals(
    transactions: readonly TransactionWithCategory[],
    dues: readonly DuePayment[],
    now: Date,
    currency: string,
    rates: RateTable,
    zone = DEVICE_ZONE
): CurrencyBucket[] {
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfDay(now);
    const end =
        zone.timeZone === null
            ? calendar.addMonths(calendar.firstOfMonth(today), 1)
            : calendar.monthPeriodStart(today, 1, 1);
    const charges = chargesBetween(
        transactionsWithoutDues(transactions, dues).filter((transaction) => transaction.transferId === null),
        now,
        today,
        end,
        zone
    );
    return currencyTotals([...charges, ...dueBetween(dues, today, end)], currency, rates);
}
