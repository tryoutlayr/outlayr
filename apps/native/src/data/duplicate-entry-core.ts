import { merchantKey } from "@outlayr/money/merchant-key";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, eq, gte, isNull, lt } from "drizzle-orm";

import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { roundToMinorUnits } from "@/domain/money";

import { notDuplicate } from "./occurrence-guard";

export interface DuplicateRow {
    amount: number;
    currency: string | null;
    date: Date;
    id: string;
    note: string;
}

export interface DuplicateTarget {
    /** My share of the entry, rounded to the entry currency's minor units. */
    amount: number;
    currency: string;
    merchant: string;
}

export interface DuplicateQueryCriteria {
    date: Date;
    income: boolean;
    zone: LedgerZone;
}

export function duplicateDayWindow(date: Date, zone: LedgerZone) {
    // Not `addDays(start, 1)`: where DST skips midnight, that runs into the next day.
    const { nextDayStart, startOfDay } = zonedCalendar(zone);
    return { end: nextDayStart(date.getTime()), start: startOfDay(date) };
}

export function duplicateCandidatesQuery(db: Database, { date, income, zone }: DuplicateQueryCriteria) {
    const { end, start } = duplicateDayWindow(date, zone);
    return db
        .select({
            amount: transactions.amount,
            currency: transactions.currency,
            date: transactions.date,
            id: transactions.id,
            note: transactions.note,
        })
        .from(transactions)
        .where(
            and(
                eq(transactions.income, income),
                gte(transactions.date, start),
                lt(transactions.date, end),
                isNull(transactions.deletedAt),
                isNull(transactions.feeForId),
                isNull(transactions.installmentId),
                isNull(transactions.transferId),
                notDuplicate
            )
        );
}

export function matchingEntry(
    rows: readonly DuplicateRow[],
    target: DuplicateTarget,
    ledgerCurrency: string
): DuplicateRow | null {
    const amount = roundToMinorUnits(target.amount, target.currency);
    if (!(amount > 0)) {
        return null;
    }
    const key = merchantKey(target.merchant);
    if (key === "") {
        return null;
    }
    let match: DuplicateRow | null = null;
    for (const row of rows) {
        if ((row.currency ?? ledgerCurrency) !== target.currency) {
            continue;
        }
        if (merchantKey(row.note) !== key) {
            continue;
        }
        const rowAmount = roundToMinorUnits(row.amount, target.currency);
        if (Math.abs(rowAmount - amount) >= 1e-9) {
            continue;
        }
        if (match === null || row.date.getTime() > match.date.getTime()) {
            match = row;
        }
    }
    return match;
}
