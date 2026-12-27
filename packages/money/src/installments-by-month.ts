import { contributionsOf } from "./budget-spent";
import type { ExpenseContribution } from "./budget-spent";
import { decimalsFor, isUsdValued } from "./currency";
import { utcDayStart } from "./ledger-zone";
import { roundMoney } from "./round";
import { allocationsFor } from "./split";
import type { Allocation, PartsByEntry } from "./split";
import { valueDatedRowsIn } from "./valuation";
import type { DatedValuable, RateTable } from "./valuation";

interface PlanSource {
    /** The account's, which the installments are written in. */
    currency: string;
    id: string;
    transactionId: string;
}

interface Installment {
    amount: number;
    dueDate: Date;
    /** 0 is the upfront payment. */
    sequence: number;
}

interface PurchaseSource {
    amount: number;
    amountUsd: number | null;
    currency: string | null;
    date: Date;
    id: string;
}

export interface PurchaseSchedule {
    boughtOn: Date;
    /** In the plan's currency: the upfront payment and whatever no installment covers. */
    onPurchaseDay: number;
    planId: string;
    rows: readonly Installment[];
}

/** By purchase id. Empty when the setting is off, so every purchase counts whole on its own day. */
export type SchedulesByPurchase = ReadonlyMap<string, PurchaseSchedule>;

export const COUNTED_WHOLE: SchedulesByPurchase = new Map();

/** Which installment of how many, and the plan that shows them all. */
export interface InstallmentPosition {
    of: number;
    planId: string;
    sequence: number;
}

/** What one entry counts on one date. */
export interface CountedPart {
    allocations: Allocation[];
    amount: number;
    date: Date;
    /** Null for what counts on the entry's own day. */
    installment: InstallmentPosition | null;
    /** The entry's id for its own day, and one of its own for each installment. */
    key: string;
}

// Rounded schedules and repriced currencies miss the price by cents. A deleted installment is at least 1/48 of it.
const ROUNDING_SHARE = 0.01;

/** Plans and installments are live ones; a plan without its purchase is skipped. */
export function schedulesByPurchase(
    plans: readonly PlanSource[],
    installments: readonly (Installment & { planId: string })[],
    purchases: readonly PurchaseSource[]
): SchedulesByPurchase {
    const rowsByPlan = new Map<string, Installment[]>();
    for (const { planId, ...row } of installments) {
        const rows = rowsByPlan.get(planId);
        if (rows) {
            rows.push(row);
        } else {
            rowsByPlan.set(planId, [row]);
        }
    }
    const purchaseById = new Map(purchases.map((row) => [row.id, row]));
    const schedules = new Map<string, PurchaseSchedule>();
    // Two devices can each give a purchase a plan before they sync; every reader has to settle on the same one.
    for (const plan of [...plans].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const rows = rowsByPlan.get(plan.id);
        const purchase = purchaseById.get(plan.transactionId);
        if (rows && purchase && !schedules.has(purchase.id)) {
            schedules.set(purchase.id, scheduleOf(purchase, plan, rows));
        }
    }
    return schedules;
}

function scheduleOf(purchase: PurchaseSource, { currency, id }: PlanSource, installments: readonly Installment[]) {
    const rows = installments
        .filter((row) => row.sequence > 0)
        .sort((a, b) => a.sequence - b.sequence || a.dueDate.getTime() - b.dueDate.getTime() || a.amount - b.amount);
    const upfront = installments.reduce((sum, row) => (row.sequence > 0 ? sum : sum + row.amount), 0);
    const scheduled = rows.reduce((sum, row) => sum + row.amount, upfront);
    const price = priceIn(purchase, currency) ?? scheduled;
    const uncovered = price - scheduled;
    return {
        boughtOn: purchase.date,
        onPurchaseDay: upfront + (uncovered > price * ROUNDING_SHARE ? uncovered : 0),
        planId: id,
        rows,
    };
}

/** Null when only a rate could tell: the stored rows alone must give every device the same split. */
function priceIn(purchase: PurchaseSource, currency: string): number | null {
    if (purchase.currency === null || purchase.currency === currency) {
        return purchase.amount;
    }
    return isUsdValued(currency) ? purchase.amountUsd : null;
}

/**
 * `amount` and its `allocations` come valued at the entry's own rate; the parts add up to both exactly. A schedule over
 * the price (interest) shares the price out. What it falls short of (deleted installments) stays on the purchase day.
 */
export function countedParts(
    entry: { amount: number; date: Date; id: string },
    allocations: readonly Allocation[],
    schedule: PurchaseSchedule | undefined,
    displayCurrency: string
): CountedPart[] {
    const { amount, date, id } = entry;
    const whole: CountedPart = { allocations: [...allocations], amount, date, installment: null, key: id };
    if (!schedule) {
        return [whole];
    }
    const { onPurchaseDay, planId, rows } = schedule;
    const total = rows.reduce((sum, row) => sum + row.amount, onPurchaseDay);
    if (rows.length === 0 || !(total > 0)) {
        return [whole];
    }

    const slots = [
        ...(onPurchaseDay > 0 ? [{ date, installment: null, key: id, weight: onPurchaseDay }] : []),
        ...rows.map((row, index) => ({
            date: row.dueDate,
            installment: { of: rows.length, planId, sequence: row.sequence },
            key: `${id}:${index}`,
            weight: row.amount,
        })),
    ];
    // Running totals round, never the parts, so no cent is lost by month or by category. The last column and the last
    // row hold the running value unrounded, for a value finer than a cent.
    const decimals = decimalsFor(displayCurrency);
    const byCategory = [...running(allocations.map((one) => one.amount)).slice(0, -1), amount];
    const byDate = running(slots.map((slot) => slot.weight));
    const upTo = (slot: number, allocation: number) => {
        const sum = byCategory[allocation + 1] ?? 0;
        return slot === slots.length - 1 ? sum : roundMoney((sum * (byDate[slot + 1] ?? 0)) / total, decimals);
    };
    return slots.map(({ weight: _, ...slot }, at) => {
        const between = (allocation: number) =>
            allocation < 0 ? 0 : upTo(at, allocation) - (at === 0 ? 0 : upTo(at - 1, allocation));
        return {
            ...slot,
            allocations: allocations.map(({ categoryId }, index) => ({
                amount: tidy(between(index) - between(index - 1)),
                categoryId,
            })),
            amount: tidy(between(allocations.length - 1)),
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

/**
 * The UTC days before `since` that hold a purchase with an installment due from then on, oldest first. Whole days,
 * because the entries of one convert together.
 */
export function purchaseDaysBefore(since: number, schedules: SchedulesByPurchase): number[] {
    const days = new Set<number>();
    for (const { boughtOn, rows } of schedules.values()) {
        if (boughtOn.getTime() < since && rows.some((row) => row.dueDate.getTime() >= since)) {
            days.add(utcDayStart(boughtOn.getTime()));
        }
    }
    return [...days].sort((a, b) => a - b);
}

/** Where a read that has to count everything from `since` on starts. */
export function readStart(since: Date, schedules: SchedulesByPurchase): Date {
    return new Date(Math.min(since.getTime(), ...purchaseDaysBefore(since.getTime(), schedules).slice(0, 1)));
}

export type Counted<Row> = Omit<Row, "amount" | "categoryId" | "date"> & {
    /** Valued in the display currency: 0 and `unvalued` when no rate converts the entry. */
    amount: number;
    categoryId: string | null;
    date: Date;
    installment: InstallmentPosition | null;
    key: string;
    unvalued: boolean;
};

interface Books {
    parts: PartsByEntry;
    schedules: SchedulesByPurchase;
}

interface Window {
    now: Date;
    since?: Date | null;
}

// Valued whole first: converting each part at its own due day would move the purchase's total.
function countedOf<Row extends DatedValuable & Allocation & { id: string }>(
    rows: readonly Row[],
    { now, since = null }: Window,
    { parts, schedules }: Books,
    displayCurrency: string,
    rates: RateTable
): { allocations: Allocation[]; entry: Counted<Row> }[] {
    const values = valueDatedRowsIn(rows, displayCurrency, rates);
    const counted = rows.flatMap((row, index) => {
        const value = values[index] ?? null;
        const whole = { amount: value ?? 0, categoryId: row.categoryId, date: row.date, id: row.id };
        const schedule = row.income ? undefined : schedules.get(row.id);
        return countedParts(whole, allocationsFor(whole, parts.get(row.id) ?? []), schedule, displayCurrency)
            .filter(({ date }) => date <= now && (since === null || date >= since))
            .map(({ allocations, ...part }) => ({
                allocations,
                entry: { ...row, ...part, categoryId: row.categoryId, unvalued: value === null },
            }));
    });
    return schedules.size > 0 ? counted.sort((a, b) => a.entry.date.getTime() - b.entry.date.getTime()) : counted;
}

export interface CountedLedger<Row> {
    /** One row per split part, for figures by category. */
    byCategory: Counted<Row>[];
    /** One row per entry and date it counts on, for totals. */
    entries: Counted<Row>[];
}

/**
 * `rows` are a read from `readStart(since)` to `now`. What falls outside `since` to `now` is dropped, so an installment
 * not due yet counts nowhere.
 */
export function countedLedger<Row extends DatedValuable & Allocation & { id: string }>(
    rows: readonly Row[],
    window: Window,
    books: Books,
    displayCurrency: string,
    rates: RateTable
): CountedLedger<Row> {
    const counted = countedOf(rows, window, books, displayCurrency, rates);
    return {
        byCategory: counted.flatMap(({ allocations, entry }) => allocations.map((one) => ({ ...entry, ...one }))),
        entries: counted.map(({ entry }) => entry),
    };
}

/** {@link countedLedger} for budgets, which read an entry whole overall and by its parts under a category. */
export function countedContributions(
    rows: readonly (DatedValuable & Allocation & { id: string })[],
    window: Window,
    books: Books,
    parentOf: (categoryId: string | null) => string | null,
    displayCurrency: string,
    rates: RateTable
): ExpenseContribution[] {
    return countedOf(rows, window, books, displayCurrency, rates).flatMap(({ allocations, entry }) =>
        contributionsOf({ ...entry, id: entry.key }, allocations, parentOf)
    );
}
