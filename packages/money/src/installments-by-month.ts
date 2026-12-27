import { decimalsFor, isUsdValued } from "./currency";
import { utcDayStart } from "./ledger-zone";
import { roundMoney } from "./round";
import type { Allocation } from "./split";

interface PlanSource {
    /** The account's, which the installments are written in. */
    currency: string;
    id: string;
    transactionId: string;
}

interface InstallmentSource {
    amount: number;
    dueDate: Date;
    planId: string;
    sequence: number;
}

export interface PurchaseSchedule {
    currency: string;
    /** In order; a sequence of 0 is the upfront payment. */
    rows: readonly Omit<InstallmentSource, "planId">[];
}

/** By purchase id. Empty when the setting is off, so every purchase counts whole on its own day. */
export type SchedulesByPurchase = ReadonlyMap<string, PurchaseSchedule>;

export const COUNTED_WHOLE: SchedulesByPurchase = new Map();

/** What one purchase counts on one date. */
export interface CountedPart {
    allocations: Allocation[];
    amount: number;
    date: Date;
    /** Null for what counts on the purchase day: the upfront payment and anything no installment covers. */
    installment: { of: number; sequence: number } | null;
    /** The purchase's id for its own day, and one of its own for each installment. */
    key: string;
}

interface Purchase {
    /** As entered, never the valued amount. */
    amount: number;
    amountUsd: number | null;
    currency: string | null;
    date: Date;
    id: string;
}

// Rounded schedules and repriced currencies miss the price by cents. A deleted installment is at least 1/48 of it.
const ROUNDING_SHARE = 0.01;

/** Both lists hold live rows only. */
export function schedulesByPurchase(
    plans: readonly PlanSource[],
    installments: readonly InstallmentSource[]
): SchedulesByPurchase {
    const rowsByPlan = new Map<string, InstallmentSource[]>();
    for (const row of installments) {
        const rows = rowsByPlan.get(row.planId);
        if (rows) {
            rows.push(row);
        } else {
            rowsByPlan.set(row.planId, [row]);
        }
    }
    const schedules = new Map<string, PurchaseSchedule>();
    // Two devices can each give a purchase a plan before they sync; every reader has to settle on the same one.
    for (const plan of [...plans].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const rows = rowsByPlan.get(plan.id);
        if (rows && !schedules.has(plan.transactionId)) {
            schedules.set(plan.transactionId, {
                currency: plan.currency,
                rows: [...rows].sort(
                    (a, b) =>
                        a.sequence - b.sequence || a.dueDate.getTime() - b.dueDate.getTime() || a.amount - b.amount
                ),
            });
        }
    }
    return schedules;
}

/** Null when only a rate could tell: the stored rows alone must give every device the same split. */
function priceIn(purchase: Purchase, currency: string): number | null {
    if (purchase.currency === null || purchase.currency === currency) {
        return purchase.amount;
    }
    return isUsdValued(currency) ? purchase.amountUsd : null;
}

function weightsOf(purchase: Purchase, { currency, rows }: PurchaseSchedule) {
    const cuotas = rows.filter((row) => row.sequence > 0);
    const upfront = rows.reduce((sum, row) => (row.sequence > 0 ? sum : sum + row.amount), 0);
    const scheduled = cuotas.reduce((sum, row) => sum + row.amount, upfront);
    const price = priceIn(purchase, currency) ?? scheduled;
    const uncovered = price - scheduled;
    return {
        cuotas,
        onPurchaseDay: upfront + (uncovered > price * ROUNDING_SHARE ? uncovered : 0),
    };
}

/**
 * `value` and its `allocations` come valued at the purchase's own rate; the parts add up to both exactly. A schedule
 * over the price (interest) shares the price out. What it falls short of (deleted installments) stays on the purchase
 * day.
 */
export function countedParts(
    purchase: Purchase,
    value: number,
    allocations: readonly Allocation[],
    schedule: PurchaseSchedule | undefined,
    displayCurrency: string
): CountedPart[] {
    const whole: CountedPart = {
        allocations: [...allocations],
        amount: value,
        date: purchase.date,
        installment: null,
        key: purchase.id,
    };
    if (!schedule) {
        return [whole];
    }
    const { cuotas, onPurchaseDay } = weightsOf(purchase, schedule);
    const total = cuotas.reduce((sum, row) => sum + row.amount, onPurchaseDay);
    if (cuotas.length === 0 || !(total > 0)) {
        return [whole];
    }

    const slots = [
        ...(onPurchaseDay > 0
            ? [{ date: purchase.date, installment: null, key: purchase.id, weight: onPurchaseDay }]
            : []),
        ...cuotas.map((row, index) => ({
            date: row.dueDate,
            installment: { of: cuotas.length, sequence: row.sequence },
            key: `${purchase.id}:${index}`,
            weight: row.amount,
        })),
    ];
    // Running totals round, never the parts, so no cent is lost by month or by category. The last column and the last
    // row hold the running value unrounded, for a value finer than a cent.
    const decimals = decimalsFor(displayCurrency);
    const byCategory = [...running(allocations.map((one) => one.amount)).slice(0, -1), value];
    const byDate = running(slots.map((slot) => slot.weight));
    const upTo = (slot: number, allocation: number) => {
        const sum = byCategory[allocation + 1] ?? 0;
        return slot === slots.length - 1 ? sum : roundMoney((sum * (byDate[slot + 1] ?? 0)) / total, decimals);
    };
    return slots.map(({ date, installment, key }, slot) => {
        const between = (allocation: number) =>
            allocation < 0 ? 0 : upTo(slot, allocation) - (slot === 0 ? 0 : upTo(slot - 1, allocation));
        return {
            allocations: allocations.map(({ categoryId }, index) => ({
                amount: tidy(between(index) - between(index - 1)),
                categoryId,
            })),
            amount: tidy(between(allocations.length - 1)),
            date,
            installment,
            key,
        };
    });
}

function running(amounts: readonly number[]): number[] {
    const sums = [0];
    for (const amount of amounts) {
        sums.push((sums.at(-1) ?? 0) + amount);
    }
    return sums;
}

// Subtracting two running totals leaves a float tail (66.66 - 33.33); ten places keeps every digit money holds.
const tidy = (value: number) => roundMoney(value, 10);

/** How far back a read starting at `since` has to go to hold every purchase with an installment due from then on. */
export function readStart(since: Date, schedules: SchedulesByPurchase, purchaseDates: ReadonlyMap<string, Date>): Date {
    let start = since.getTime();
    for (const [id, { rows }] of schedules) {
        const bought = purchaseDates.get(id)?.getTime();
        if (bought !== undefined && bought < start && rows.some((row) => row.dueDate >= since)) {
            // Entries of one UTC day convert together, so the whole day has to be there.
            start = utcDayStart(bought);
        }
    }
    return new Date(start);
}
