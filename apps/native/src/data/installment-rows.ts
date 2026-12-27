import { countedParts } from "@outlayr/money/installments-by-month";
import type { InstallmentPosition, PurchaseSchedule, SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import { valueDatedRowsIn } from "@outlayr/money/valuation";
import type { RateTable } from "@outlayr/money/valuation";

import type { CountedValue } from "@/domain/counted-row";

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

function countedIn(row: CutRow, amount: number, schedule: PurchaseSchedule, displayCurrency: string) {
    return countedParts(
        { amount, date: row.date, id: row.id },
        [{ amount, categoryId: row.categoryId }],
        schedule,
        displayCurrency
    );
}

/**
 * Cuts each row by the installments due inside `window`. A row keeps the entry's own currency to show, and `counted`
 * holds what it adds to a total.
 */
export function cutInstallmentRows<Row extends CutRow>(
    rows: readonly Row[],
    schedules: SchedulesByPurchase,
    window: RowWindow,
    displayCurrency: string,
    rates: RateTable
): (Cut & Row)[] {
    const values = schedules.size === 0 ? [] : valueDatedRowsIn(rows, displayCurrency, rates);
    const cut = rows.flatMap((row, at): (Cut & Row)[] => {
        const schedule = row.income ? undefined : schedules.get(row.id);
        if (schedule === undefined) {
            return inside(row.date, window) ? [{ ...row, installment: null, key: row.id }] : [];
        }
        const own = countedIn(row, row.amount, schedule, row.currency ?? displayCurrency);
        const { amountUsd } = row;
        const dollars = amountUsd === null ? [] : countedIn(row, amountUsd, schedule, "USD");
        const value = values[at] ?? null;
        const worth = value === null ? [] : countedIn(row, value, schedule, displayCurrency);
        return own.flatMap((part, index) =>
            inside(part.date, window)
                ? [
                      {
                          ...row,
                          amount: part.amount,
                          amountUsd: dollars[index]?.amount ?? null,
                          counted: { boughtOn: row.date, value: worth[index]?.amount ?? null },
                          date: part.date,
                          installment: part.installment,
                          key: part.key,
                      },
                  ]
                : []
        );
    });
    return schedules.size === 0 ? cut : cut.sort((a, b) => b.date.getTime() - a.date.getTime());
}
