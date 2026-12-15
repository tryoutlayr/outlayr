import { DAY_MS } from "@outlayr/money/ledger-zone";
import { occurrenceId, readOccurrencePeriod } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { and, eq, gte, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";

import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";

export const notDuplicate = sql`${transactions.occurrencePeriod} IS NOT ('duplicate/' || ${transactions.id})`;

export const oneOff = {
    onceRecurring: false,
    recurringAnchorDay: null,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: RECURRING_TYPE.none,
};

// The writer's zone was never stored. Only one clamped anchor date can span this instant across UTC-12 to UTC+14.
const east = 14 * 3_600_000;
const west = 12 * 3_600_000;

function anchorDate(date: Date, anchor: number) {
    const ms = date.getTime();
    for (const bound of [ms - west, ms + east]) {
        const at = new Date(bound);
        const year = at.getUTCFullYear();
        const month = at.getUTCMonth();
        const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const day = Date.UTC(year, month, Math.min(anchor, last));
        if (day - east <= ms && ms < day + DAY_MS + west) {
            return day;
        }
    }
    return null;
}

interface Candidate {
    amount: number;
    currency?: string | null;
    income: boolean;
    recurringEndDate?: Date | null;
    date: Date;
    id: string;
    occurrencePeriod?: string | null;
    recurringAnchorDay?: number | null;
    recurringCoefficient?: number;
    recurringType?: number;
}

// A legacy charge loses its rule when retired. Only match a still-scheduled charge, and prove both ids derive
// from the same parent. Neither similar amounts nor nearby dates establish that.
export async function legacyOccurrenceOwner(db: Database, row: Candidate, carrierId?: string) {
    const { recurringType: type, recurringCoefficient: every, recurringAnchorDay: anchor } = row;
    if (
        (type !== RECURRING_TYPE.monthly && type !== RECURRING_TYPE.yearly) ||
        anchor == null ||
        anchor < 1 ||
        anchor > 31 ||
        every == null
    ) {
        return null;
    }
    const day = anchorDate(row.date, anchor);
    if (day === null) {
        return null;
    }
    const candidates = await db
        .select({ date: transactions.date, id: transactions.id, period: transactions.occurrencePeriod })
        .from(transactions)
        .where(
            and(
                ne(transactions.id, row.id),
                eq(transactions.onceRecurring, true),
                eq(transactions.amount, row.amount),
                eq(transactions.income, row.income),
                row.currency == null ? isNull(transactions.currency) : eq(transactions.currency, row.currency),
                row.recurringEndDate == null
                    ? isNull(transactions.recurringEndDate)
                    : eq(transactions.recurringEndDate, row.recurringEndDate),
                eq(transactions.recurringType, type),
                eq(transactions.recurringCoefficient, every),
                eq(transactions.recurringAnchorDay, anchor),
                row.occurrencePeriod == null
                    ? isNotNull(transactions.occurrencePeriod)
                    : isNull(transactions.occurrencePeriod),
                gte(transactions.date, new Date(day - east)),
                lt(transactions.date, new Date(day + DAY_MS + west))
            )
        );
    for (const candidate of candidates) {
        const period = row.occurrencePeriod ?? candidate.period;
        const parent = carrierId ?? readOccurrencePeriod(period)?.root;
        if (
            parent &&
            occurrenceId(parent, row.date) === row.id &&
            occurrenceId(parent, candidate.date) === candidate.id
        ) {
            return candidate.id;
        }
    }
    return null;
}
