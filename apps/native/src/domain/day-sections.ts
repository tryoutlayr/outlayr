import { currencyTotals } from "@outlayr/money/currency-totals";
import type { CurrencyBucket } from "@outlayr/money/currency-totals";
import { utcDateString } from "@outlayr/money/dates";
import { isExact, valueRowsIn } from "@outlayr/money/valuation";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { asCounted } from "./counted-row";
import type { CountedValue } from "./counted-row";
import { growing } from "./growing";
import { DEFAULT_CURRENCY } from "./money";

export interface DayGroupable {
    amount: number;
    amountUsd?: number | null;
    counted?: CountedValue;
    /** Null: the entry stated no currency, and today's ledger currency cannot be assumed to match. */
    currency?: string | null;
    /** Converts at this instant's rate; `day` is a local midnight, the wrong UTC day for half the world. */
    date?: Date;
    day: Date;
    /** On a Log transfer: money moved between the user's own accounts is neither income nor spending. */
    excludedFromTotals?: boolean;
    feeForId?: string | null;
    id?: string;
    income: boolean;
    transferId?: string | null;
    valued?: number | null;
}

export interface DaySection<T> {
    data: T[];
    day: Date;
    key: string;
    /** Adds currencies together, so only meaningful on a one-currency day; prefer {@link DaySection.totals}. */
    total: number;
    totals: CurrencyBucket[];
}

/** A purchase carries one card fee; a transfer can carry one per side. */
export type WithFee<T> = T & { fees?: readonly T[] };

export type Valued<T> = T & Pick<DayGroupable, "valued">;

const instant = (row: DayGroupable): number => (row.date ?? row.day).getTime();

function feeParent(row: DayGroupable): string | null {
    const parent = row.feeForId ?? row.transferId ?? null;
    return parent === row.id ? null : parent;
}

export function foldFees<T extends DayGroupable>(rows: readonly T[]): WithFee<T>[] {
    const ids = new Set(rows.map((row) => row.id));
    const fees = new Map<string, T[]>();
    for (const row of rows) {
        const parent = feeParent(row);
        if (parent !== null && ids.has(parent)) {
            const folded = fees.get(parent);
            if (folded) {
                folded.push(row);
            } else {
                fees.set(parent, [row]);
            }
        }
    }
    // Two installments of one purchase share its id, and its fee was charged once.
    const charged = new Set<string>();
    return rows.flatMap((row) => {
        const parent = feeParent(row);
        if (parent !== null && fees.get(parent)?.includes(row)) {
            return [];
        }
        const folded = row.id === undefined || charged.has(row.id) ? undefined : fees.get(row.id);
        if (row.id === undefined || folded === undefined) {
            return [row];
        }
        charged.add(row.id);
        return [{ ...row, fees: folded }];
    });
}

/** Values rows from the header's own `(currency, UTC day, direction)` cells, so they add up to it to the cent. */
export function valueRows<T extends DayGroupable>(
    rows: readonly T[],
    currency: string,
    rates: RateTable | undefined
): readonly Valued<T>[] {
    if (!rates) {
        return rows;
    }
    const counted = rows.filter((row) => !row.excludedFromTotals);
    const valuables = counted.map((each) => {
        const row = asCounted(each, currency);
        return {
            amount: row.amount,
            amountUsd: row.amountUsd ?? null,
            currency: row.currency ?? null,
            // The key `toCells` files the row under, so it lands in its header's cell.
            dateKey: row.date ? utcDateString(row.date.getTime()) : "",
            income: row.income,
        };
    });
    const values = valueRowsIn(valuables, currency, rates);
    const valued = new Map<T, number | null>();
    for (const [index, row] of counted.entries()) {
        const valuable = valuables[index];
        valued.set(row, valuable !== undefined && isExact(valuable, currency, rates) ? (values[index] ?? null) : null);
    }
    return rows.map((row) => ({ ...row, valued: valued.get(row) ?? null }));
}

function groupBy<T extends DayGroupable>(
    rows: readonly T[],
    keyOf: (row: DayGroupable) => number,
    globalCurrency: string,
    rates: RateTable | undefined
): DaySection<WithFee<Valued<T>>>[] {
    const sections: DaySection<T>[] = [];
    const byKey = new Map<number, DaySection<T>>();
    for (const row of rows) {
        const key = keyOf(row);
        let section = byKey.get(key);
        if (!section) {
            section = { data: [], day: new Date(key), key: String(key), total: 0, totals: [] };
            byKey.set(key, section);
            sections.push(section);
        }
        section.data.push(row);
    }
    sections.sort((a, b) => b.day.getTime() - a.day.getTime());
    for (const section of sections) {
        section.data.sort((a, b) => instant(b) - instant(a));
        section.totals = currencyTotals(
            section.data.filter((row) => !row.excludedFromTotals).map((row) => asCounted(row, globalCurrency)),
            globalCurrency,
            rates
        );
        // From the buckets, not re-summed rows, so a one-currency total matches the header to the cent.
        let total = 0;
        for (const bucket of section.totals) {
            total += bucket.amount;
        }
        section.total = total;
    }
    return sections.map((section) => ({
        ...section,
        data: foldFees(valueRows(section.data, globalCurrency, rates)),
    }));
}

/**
 * Newest first, keyed on the local day of the row's instant: the stored `day` is midnight in the zone it was
 * saved in, so keying on it splits one day in two after a zone change.
 */
export function groupByDay<T extends DayGroupable>(
    rows: readonly T[],
    globalCurrency: string = DEFAULT_CURRENCY,
    rates?: RateTable,
    zone = DEVICE_ZONE
): DaySection<WithFee<Valued<T>>>[] {
    const { startOfLocalDay } = zonedCalendar(zone);
    return groupBy(rows, (row) => startOfLocalDay(instant(row)), globalCurrency, rates);
}

/** {@link groupByDay} by local month; each section's `day` is the month's first midnight. */
export function groupByMonth<T extends DayGroupable>(
    rows: readonly T[],
    globalCurrency: string,
    rates?: RateTable,
    zone = DEVICE_ZONE
): DaySection<WithFee<Valued<T>>>[] {
    const { firstOfMonth } = zonedCalendar(zone);
    return groupBy(rows, (row) => firstOfMonth(new Date(instant(row))).getTime(), globalCurrency, rates);
}

/** A zone change can push the stored `day` across a local day, so halves that meet or cross regroup whole. */
export function joinDaySections<T>(
    newer: DaySection<T>[],
    older: DaySection<T>[],
    regroup: () => DaySection<T>[]
): DaySection<T>[] {
    const oldestNewer = newer.at(-1);
    const [newestOlder] = older;
    if (!oldestNewer || !newestOlder) {
        return oldestNewer ? newer : older;
    }
    return newestOlder.day.getTime() < oldestNewer.day.getTime() ? [...newer, ...older] : regroup();
}

/** For rows that grow by older ones (the Log paging): groups only the added rows and joins them on. One per list. */
export function groupByDayAsItGrows<T extends DayGroupable>(
    globalCurrency: string,
    rates?: RateTable,
    zone = DEVICE_ZONE
) {
    return growing(
        (rows: readonly T[]) => groupByDay(rows, globalCurrency, rates, zone),
        (held, added, rows) => joinDaySections(held, added, () => groupByDay(rows, globalCurrency, rates, zone))
    );
}

/** Runs the first `cap` rows on to the end of the last one's day, so no header totals part of a day. */
export function capAtDayEnd(rows: readonly DayGroupable[], cap: number, zone = DEVICE_ZONE): number {
    const last = rows[cap - 1];
    if (rows.length <= cap || !last) {
        return rows.length;
    }
    const { startOfLocalDay } = zonedCalendar(zone);
    const lastDay = startOfLocalDay(instant(last));
    const next = rows.findIndex((row, index) => index >= cap && startOfLocalDay(instant(row)) !== lastDay);
    return next === -1 ? rows.length : next;
}
