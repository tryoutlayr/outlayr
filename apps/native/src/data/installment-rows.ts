import { decimalsFor } from "@outlayr/money/currency";
import { countedParts, wholeValues } from "@outlayr/money/installments-by-month";
import type { InstallmentPosition, PurchaseSchedule, SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import { roundMoney } from "@outlayr/money/round";
import { allocationsFor } from "@outlayr/money/split";
import type { PartsByEntry } from "@outlayr/money/split";
import type { RateTable } from "@outlayr/money/valuation";

import type { CountedValue } from "@/domain/counted-row";

import { categoryScopedRows } from "./splits-core";
import type { TransactionWithCategory } from "./transactions";

interface Cut {
    counted?: CountedValue;
    installment: InstallmentPosition | null;
    key: string;
}

export type InstallmentRow = TransactionWithCategory & Cut;

type CutRow = Pick<
    TransactionWithCategory,
    "amount" | "amountUsd" | "categoryId" | "currency" | "date" | "id" | "income"
>;

export interface RowWindow {
    endInclusive: boolean;
    endMs: number;
    /** A hard upper bound on the row's own date, as the insights reads clamp to now. */
    maxMs?: number;
    startMs: number;
}

function inside(date: Date, { endInclusive, endMs, maxMs, startMs }: RowWindow): boolean {
    const at = date.getTime();
    return at >= startMs && (endInclusive ? at <= endMs : at < endMs) && (maxMs === undefined || at <= maxMs);
}

type ListRow = CutRow & Parameters<typeof categoryScopedRows>[0][number];

/**
 * The rows a list shows for `window`: each entry, or the installments of it that are due inside. Under a category, only
 * that much of the row, taken after the cut like every total. A row keeps the entry's own currency to show, and
 * `counted` holds what it adds to a total.
 */
export function cutInstallmentRows<Row extends ListRow>(
    rows: readonly Row[],
    {
        categoryIds,
        parts,
        schedules,
    }: { categoryIds: string[] | null; parts: PartsByEntry; schedules: SchedulesByPurchase },
    window: RowWindow,
    displayCurrency: string,
    rates: RateTable
): (Cut & Row)[] {
    const scoped = categoryIds ? categoryScopedRows(rows, parts, categoryIds) : rows;
    if (schedules.size === 0) {
        return scoped.map((row) => ({ ...row, installment: null, key: row.id }));
    }
    const values = wholeValues(rows, schedules, displayCurrency, rates);
    const whole = new Map(rows.map((row, at) => [row.id, { row, value: values[at] ?? null }]));
    const scope = categoryIds && new Set(categoryIds);
    const cutOf = (row: Row, amount: number | null, schedule: PurchaseSchedule, currency: string) => {
        if (amount === null) {
            return [];
        }
        const entry = { amount, categoryId: row.categoryId, date: row.date, id: row.id };
        const shares = allocationsFor(entry, parts.get(row.id) ?? []);
        return countedParts(entry, shares, schedule, currency).map((part) => ({
            ...part,
            inScope: scope
                ? part.allocations.reduce(
                      (sum, one) => (one.categoryId !== null && scope.has(one.categoryId) ? sum + one.amount : sum),
                      0
                  )
                : part.amount,
        }));
    };
    const cut = scoped.flatMap((row): (Cut & Row)[] => {
        const schedule = row.income ? undefined : schedules.get(row.id);
        const entry = whole.get(row.id);
        if (schedule === undefined || entry === undefined) {
            return inside(row.date, window) ? [{ ...row, installment: null, key: row.id }] : [];
        }
        const { amount, amountUsd, currency, lent } = entry.row;
        const own = cutOf(entry.row, amount, schedule, currency ?? displayCurrency);
        const dollars = cutOf(entry.row, amountUsd, schedule, "USD");
        const worth = cutOf(entry.row, entry.value, schedule, displayCurrency);
        return own.flatMap((part, index) =>
            inside(part.date, window)
                ? [
                      {
                          ...row,
                          amount: part.inScope,
                          amountUsd: dollars[index]?.inScope ?? null,
                          counted: { boughtOn: row.date, value: worth[index]?.inScope ?? null },
                          date: part.date,
                          installment: part.installment,
                          key: part.key,
                          // What was lent goes out with each installment too, beside the part another category holds.
                          lent:
                              part.amount -
                              part.inScope +
                              (amount > 0
                                  ? roundMoney((lent * part.amount) / amount, decimalsFor(currency ?? displayCurrency))
                                  : 0),
                      },
                  ]
                : []
        );
    });
    return cut.sort((a, b) => b.date.getTime() - a.date.getTime());
}
