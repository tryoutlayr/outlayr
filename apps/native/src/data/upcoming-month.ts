import { currencyTotals } from "@outlayr/money/currency-totals";
import type { CurrencyBucket } from "@outlayr/money/currency-totals";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { foldFees, valueRows } from "@/domain/day-sections";
import { chargesBetween, occurrencesBetween } from "@/domain/upcoming";

import type { DuePayment } from "./due-payments";
import { dueBetween } from "./due-payments";
import type { TransactionWithCategory } from "./transactions";
import type { UpcomingEntry } from "./upcoming-merge";
import { mergeUpcoming, transactionsWithoutDues } from "./upcoming-merge";

export interface UpcomingMonth {
    month: Date;
    entries: UpcomingEntry[];
    paid: UpcomingEntry[];
    totals: CurrencyBucket[];
}

export interface UpcomingMonthInput {
    transactions: readonly TransactionWithCategory[];
    dues: readonly DuePayment[];
    paid: readonly TransactionWithCategory[];
    now: Date;
    offset: number;
    currency: string;
    rates: RateTable;
    zone?: LedgerZone;
}

function isOverdueCuota(due: DuePayment): boolean {
    return due.kind === "cuota" && due.overdue;
}

function duesInRange(dues: readonly DuePayment[], from: Date, to: Date, includeOverdue: boolean): DuePayment[] {
    const picked = dueBetween(dues, from, to);
    return includeOverdue ? picked : picked.filter((due) => !isOverdueCuota(due));
}

export function upcomingMonth(input: UpcomingMonthInput): UpcomingMonth {
    const zone = input.zone ?? DEVICE_ZONE;
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfDay(input.now);
    const currentMonth = calendar.firstOfMonth(today);
    const month =
        input.offset === 0 ? currentMonth : calendar.startOfDay(calendar.shiftMonthStart(currentMonth, input.offset));
    const start = input.offset === 0 ? today : month;
    const end = calendar.startOfDay(calendar.shiftMonthStart(month, 1));
    const includeOverdue = input.offset === 0;
    const withoutDues = transactionsWithoutDues(input.transactions, input.dues);
    const entries: UpcomingEntry[] = [];

    for (const transaction of withoutDues) {
        for (const occurrence of occurrencesBetween([transaction], input.now, start, end, zone)) {
            const dayKey = calendar.dayKey(occurrence.date.getTime());
            entries.push({
                date: occurrence.date,
                id: `${transaction.id}:${dayKey}`,
                kind: "transaction",
                transaction,
            });
        }
    }
    for (const due of duesInRange(input.dues, start, end, includeOverdue)) {
        entries.push({ date: due.dueOn, id: due.id, kind: "due", due });
    }
    entries.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));

    const expenseRows = withoutDues.filter((transaction) => transaction.transferId === null);
    const charges = chargesBetween(expenseRows, input.now, start, end, zone);
    const totals = currencyTotals(
        [...charges, ...duesInRange(input.dues, start, end, includeOverdue)],
        input.currency,
        input.rates
    );

    let paid: UpcomingEntry[] = [];
    if (input.offset === 0) {
        const entryDays = new Map<string, Set<string>>();
        for (const entry of entries) {
            const id = entry.kind === "transaction" ? entry.transaction.id : entry.id;
            const dayKey = calendar.dayKey(entry.date.getTime());
            const days = entryDays.get(id);
            if (days === undefined) {
                entryDays.set(id, new Set([dayKey]));
            } else {
                days.add(dayKey);
            }
        }
        paid = input.paid
            .filter((row) => {
                const date = row.date.getTime();
                if (date < month.getTime() || date > input.now.getTime()) {
                    return false;
                }
                return !entryDays.get(row.id)?.has(calendar.dayKey(date));
            })
            .map((row): UpcomingEntry => ({ date: row.date, id: row.id, kind: "transaction", transaction: row }))
            .sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
    }

    return { month, entries, paid, totals };
}

export function laterEntries(
    input: Omit<UpcomingMonthInput, "offset" | "paid" | "currency" | "rates">
): UpcomingEntry[] {
    const zone = input.zone ?? DEVICE_ZONE;
    const calendar = zonedCalendar(zone);
    const currentMonth = calendar.firstOfMonth(calendar.startOfDay(input.now));
    const afterNext = calendar.startOfDay(calendar.shiftMonthStart(currentMonth, 2));
    // A schedule shows its next charge only, so a plan does too: `dues` comes soonest first.
    const plans = new Set<string>();
    const dues = input.dues.filter((due) => {
        if (due.kind !== "cuota") {
            return true;
        }
        const next = !plans.has(due.planId);
        plans.add(due.planId);
        return next;
    });
    const transactions = transactionsWithoutDues(input.transactions, input.dues);
    return mergeUpcoming(transactions, dues, input.now, { from: afterNext, zone });
}

/** Values each charge on the day it lands, as the month's total does, and folds that day's fees into their charge. */
export function valueEntries(
    entries: readonly UpcomingEntry[],
    currency: string,
    rates: RateTable,
    zone: LedgerZone = DEVICE_ZONE
): UpcomingEntry[] {
    const { dayKey } = zonedCalendar(zone);
    const transactions = entries.filter((entry) => entry.kind === "transaction");
    // Rounding is shared out in order, so what the total leaves out is valued after what it counts.
    const charges = [...transactions.filter(isToPay), ...transactions.filter((entry) => !isToPay(entry))];
    const values = valueRows(
        charges.map(({ date, transaction }) => ({ ...transaction, date })),
        currency,
        rates
    );
    const days = new Map<string, TransactionWithCategory[]>();
    for (const [index, { date, transaction }] of charges.entries()) {
        const key = dayKey(date.getTime());
        // Keeps the stored date, which the row's menu reads.
        const row = { ...transaction, valued: values[index]?.valued ?? null };
        days.set(key, [...(days.get(key) ?? []), row]);
    }
    const folded = new Map([...days].map(([key, rows]) => [key, new Map(foldFees(rows).map((row) => [row.id, row]))]));
    return entries.flatMap((entry): UpcomingEntry[] => {
        if (entry.kind === "due") {
            return [entry];
        }
        const transaction = folded.get(dayKey(entry.date.getTime()))?.get(entry.transaction.id);
        return transaction === undefined ? [] : [{ ...entry, transaction }];
    });
}

/** What the month's total counts: a charge or a due. Income and transfers are listed apart. */
export function isToPay(entry: UpcomingEntry): boolean {
    return entry.kind === "due" || (!entry.transaction.income && entry.transaction.transferId === null);
}

interface LeadingTotal {
    lead: CurrencyBucket;
    others: CurrencyBucket[];
}

/** The profile's currency leads however few payments it has; a zero in it never hides what is owed in another. */
export function leadingTotal(totals: readonly CurrencyBucket[], currency: string): LeadingTotal {
    const counted = totals.filter((total) => total.transactionCount > 0);
    const own = counted.find((total) => total.currencyCode === currency) ?? counted[0];
    const lead = own ?? { amount: 0, currencyCode: currency, transactionCount: 0 };
    return { lead, others: counted.filter((total) => total !== lead) };
}

export function entriesByDay(
    month: UpcomingMonth,
    zone: LedgerZone = DEVICE_ZONE
): ReadonlyMap<string, { entry: UpcomingEntry; paid: boolean }[]> {
    const calendar = zonedCalendar(zone);
    const days = new Map<string, { entry: UpcomingEntry; paid: boolean }[]>();
    const add = (entry: UpcomingEntry, paid: boolean) => {
        const key = calendar.dayKey(entry.date.getTime());
        const item = { entry, paid };
        const day = days.get(key);
        if (day === undefined) {
            days.set(key, [item]);
        } else {
            day.push(item);
        }
    };
    for (const entry of month.paid) {
        add(entry, true);
    }
    for (const entry of month.entries) {
        add(entry, false);
    }
    return days;
}
