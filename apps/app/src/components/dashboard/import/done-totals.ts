import { balanceCheckable } from "@/lib/import-file";
import type { StatementCheck } from "@/lib/import-file";

export interface SavedRow {
    amount: number;
    categoryId: string | null;
    currency: string;
    income: boolean;
}

interface CategoryTotal {
    amount: number;
    count: number;
    id: string | null;
    /** The category's part of that currency's spending, between 0 and 1. */
    share: number;
}

export interface CurrencyTotals {
    categories: readonly CategoryTotal[];
    currency: string;
    in: number;
    inCount: number;
    net: number;
    out: number;
    outCount: number;
}

interface ProjectionRow {
    at: number;
    amount: number;
    currency: string | null;
    income: boolean;
}

export interface BalanceProjection {
    after: number;
    before: number;
    net: number;
}

/**
 * The balance the account lands on after the rows land. Every included row must be in the account's currency:
 * adding another currency's amount to this balance would invent a rate.
 */
export function projectBalance(
    balance: number,
    currency: string,
    rows: readonly ProjectionRow[],
    now: number
): BalanceProjection | null {
    const eligible = rows.filter((row) => row.at <= now);
    if (!balanceCheckable(eligible, currency)) {
        return null;
    }
    const net = eligible.reduce((sum, row) => sum + (row.income ? row.amount : -row.amount), 0);
    return { after: balance + net, before: balance, net };
}

interface StatementVerdict {
    /** Signed gap between the projected balance and the statement's ending balance. */
    off: number;
    end: number;
}

/** A statement only speaks about one currency; null when it was never supplied. */
export function statementVerdict(after: number, statement: StatementCheck | null): StatementVerdict | null {
    if (statement === null) {
        return null;
    }
    const off = after - statement.end;
    return Math.abs(off) < 0.005 ? { end: statement.end, off: 0 } : { end: statement.end, off };
}

/**
 * Done's balance line compares one amount in the account's currency. A repaired row that landed is in the
 * saved rows, not the pending ones, so both count.
 */
export function balanceCheckOf(
    saved: readonly { currency: string | null }[],
    repaired: readonly { currency: string | null }[],
    currency: string
) {
    return balanceCheckable([...saved, ...repaired], currency);
}

/** Done reads its figures from the rows the import saved, so two currencies never add up as one. */
export function totalsByCurrency(rows: readonly SavedRow[]): readonly CurrencyTotals[] {
    const byCurrency = new Map<string, SavedRow[]>();
    for (const row of rows) {
        const held = byCurrency.get(row.currency) ?? [];
        held.push(row);
        byCurrency.set(row.currency, held);
    }
    return [...byCurrency.entries()]
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([currency, held]) => {
            const income = held.filter((row) => row.income);
            const expense = held.filter((row) => !row.income);
            const out = expense.reduce((sum, row) => sum + row.amount, 0);
            const groups = new Map<string | null, { amount: number; count: number }>();
            for (const row of expense) {
                const group = groups.get(row.categoryId) ?? { amount: 0, count: 0 };
                groups.set(row.categoryId, { amount: group.amount + row.amount, count: group.count + 1 });
            }
            const categories = [...groups.entries()]
                .map(([id, group]) => ({
                    ...group,
                    id,
                    share: out > 0 ? group.amount / out : 0,
                }))
                .toSorted(
                    (left, right) => Number(left.id === null) - Number(right.id === null) || right.amount - left.amount
                );
            return {
                categories,
                currency,
                in: income.reduce((sum, row) => sum + row.amount, 0),
                inCount: income.length,
                net: income.reduce((sum, row) => sum + row.amount, 0) - out,
                out,
                outCount: expense.length,
            };
        });
}
