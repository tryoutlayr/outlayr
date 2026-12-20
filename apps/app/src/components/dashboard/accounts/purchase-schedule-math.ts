import { decimalsFor } from "@outlayr/money/currency";
import { EVERY_OPTIONS } from "@outlayr/money/installment-draft";
import type { EveryOption } from "@outlayr/money/installment-draft";
import { generateSchedule } from "@outlayr/money/installments";
import { roundMoney } from "@outlayr/money/round";

const pad = (value: number) => String(value).padStart(2, "0");

export const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const fromKey = (key: string) => {
    const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
    return new Date(year, month - 1, day);
};

// The schedule helpers compare device-local days. Project both ledger dates onto that same calendar.
export function purchaseDates(today: string, firstDueKey: string | null) {
    return { firstDue: firstDueKey === null ? null : fromKey(firstDueKey), now: fromKey(today) };
}

export interface AheadLine {
    amount: number;
    dueDay: string;
    sequence: number;
}

export interface DueLine extends AheadLine {
    leftAfter: number;
}

export interface CondensedSchedule {
    below: number;
    head: readonly DueLine[];
    more: { amount: number; count: number; equal: boolean } | null;
    paid: { left: number; payment: number } | null;
    tail: readonly DueLine[];
}

/** What remains after each future payment, in whole minor units so cents never drift. */
export function leftAfterEach(ahead: readonly { amount: number }[], currency: string): number[] {
    const decimals = decimalsFor(currency);
    let left = roundMoney(
        ahead.reduce((sum, row) => sum + row.amount, 0),
        decimals
    );
    return ahead.map((row) => {
        left = roundMoney(left - row.amount, decimals);
        return Math.max(0, left);
    });
}

export function belowPrice(price: number, total: number, currency: string): number {
    return roundMoney(Math.max(0, price - total), decimalsFor(currency));
}

export function condensedSchedule({
    ahead,
    currency,
    paidNow,
    price,
    total,
}: {
    ahead: readonly AheadLine[];
    currency: string;
    paidNow: number;
    price: number;
    total: number;
}): CondensedSchedule {
    const decimals = decimalsFor(currency);
    const lefts = leftAfterEach(ahead, currency);
    const rows: DueLine[] = ahead.map((row, index) => ({ ...row, leftAfter: lefts[index] ?? 0 }));
    const paid =
        paidNow > 0
            ? {
                  left: roundMoney(
                      ahead.reduce((sum, row) => sum + row.amount, 0),
                      decimals
                  ),
                  payment: roundMoney(paidNow, decimals),
              }
            : null;
    const below = belowPrice(price, total, currency);
    if (rows.length <= 5) {
        return { below, head: rows, more: null, paid, tail: [] };
    }
    const middle = rows.slice(2, -2);
    const first = middle[0]?.amount;
    const equal = middle.every((row) => row.amount === first);
    const amount = equal
        ? (first ?? 0)
        : roundMoney(
              middle.reduce((sum, row) => sum + row.amount, 0),
              decimals
          );
    return {
        below,
        head: rows.slice(0, 2),
        more: { amount, count: middle.length, equal },
        paid,
        tail: rows.slice(-2),
    };
}

export function placeholderDueDays({
    count,
    currency,
    every,
    firstDue,
    purchaseDay,
}: {
    count: number;
    currency: string;
    every: EveryOption;
    firstDue: Date | null;
    purchaseDay: Date;
}): string[] {
    return generateSchedule({
        amount: { each: 1 },
        count,
        currency,
        firstDue: firstDue ?? undefined,
        interval: EVERY_OPTIONS[every],
        purchaseDay,
    }).map((row) => dayKey(row.dueDate));
}
