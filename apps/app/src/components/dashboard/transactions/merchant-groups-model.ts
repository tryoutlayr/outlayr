import type { Ledger, LedgerRow } from "../../../lib/dashboard-series-ledger";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { tally } from "./model";

export type MerchantSortKey = "spending" | "frequency" | "latest";

export interface MerchantSort {
    by: MerchantSortKey;
    desc: boolean;
}

export type ExpenseRow = FoldedRow & LedgerRow;

export interface MerchantGroup {
    /** Spent divided by charges, kept unrounded so the formatter owns the currency step. */
    average: number;
    /** Distinct top-level categories the charges sit in. */
    categoryCount: number;
    /** The category holding the most spending, shown as the group's category. */
    categoryId: string;
    charges: number;
    imageKey: string | null;
    key: string;
    latestAt: number;
    latestDay: string;
    /** The trimmed merchant note every charge shares; empty when the row has no merchant. */
    name: string;
    rows: readonly ExpenseRow[];
    share: number;
    spent: number;
    unlabelled: boolean;
}

export interface MerchantGroupsView {
    expenses: number;
    groups: readonly MerchantGroup[];
    total: number;
}

export interface MerchantGroupOptions {
    /** A merchant logo from the entry's catalog record, when one exists. */
    imageKeyOf?: (row: FoldedRow) => string | null | undefined;
}

const NOTE = "note:";
const UNLABELLED = "unlabelled";

export const SPENDING_FIRST: MerchantSort = { by: "spending", desc: true };

const isExpense = (row: FoldedRow): row is ExpenseRow => "income" in row && !row.income;

interface Bucket {
    categories: Map<string, number>;
    latestAt: number;
    latestDay: string;
    /** Every exact spelling and how often it appears, so the label is not whatever row came first. */
    spellings: Map<string, number>;
    rows: ExpenseRow[];
}

/**
 * One group per trimmed merchant note, compared without case. A blank note is its own group instead of borrowing the
 * fallback category, which would name a merchant that is not there. Fees stay with the charge they belong to, and an
 * orphan fee waits in the unlabelled group so its spending still counts once.
 */
export function merchantGroupsOf(
    ledger: Pick<Ledger, "currency">,
    rows: readonly FoldedRow[],
    options: MerchantGroupOptions = {}
): MerchantGroupsView {
    const ids = new Set<string>();
    for (const row of rows) {
        if (isExpense(row)) {
            ids.add(row.id);
        }
    }
    const buckets = new Map<string, Bucket>();
    const kept: ExpenseRow[] = [];
    for (const row of rows) {
        if (!isExpense(row) || (row.feeFor !== null && ids.has(row.feeFor))) {
            continue;
        }
        kept.push(row);
        // A fee is never a merchant, even when its note carries the charge's name.
        const name = row.feeFor === null ? row.note.trim() : "";
        const unlabelled = name === "";
        const key = unlabelled ? UNLABELLED : `${NOTE}${name.toLocaleLowerCase()}`;
        const { amount } = figureOf(ledger, row);
        const known = buckets.get(key);
        if (known) {
            known.rows.push(row);
            known.categories.set(row.topId, (known.categories.get(row.topId) ?? 0) + amount);
            known.spellings.set(name, (known.spellings.get(name) ?? 0) + 1);
            if (row.at > known.latestAt) {
                known.latestAt = row.at;
                known.latestDay = row.day;
            }
        } else {
            buckets.set(key, {
                categories: new Map([[row.topId, amount]]),
                latestAt: row.at,
                latestDay: row.day,
                rows: [row],
                spellings: new Map([[name, 1]]),
            });
        }
    }
    const total = tally(ledger, kept).out;
    const groups = [...buckets.entries()].map(([key, bucket]): MerchantGroup => {
        const sorted = bucket.rows.toSorted((left, right) => right.at - left.at || left.id.localeCompare(right.id));
        const spent = tally(ledger, sorted).out;
        let categoryId = "";
        let categorySpend = Number.NEGATIVE_INFINITY;
        for (const [id, amount] of bucket.categories) {
            if (amount > categorySpend) {
                categoryId = id;
                categorySpend = amount;
            }
        }
        let imageKey: string | null = null;
        for (const row of sorted) {
            const found = options.imageKeyOf?.(row);
            if (found) {
                imageKey = found;
                break;
            }
        }
        const name =
            [...bucket.spellings].toSorted(
                (left, right) => right[1] - left[1] || left[0].localeCompare(right[0])
            )[0]?.[0] ?? "";
        return {
            average: spent / sorted.length,
            categoryCount: bucket.categories.size,
            categoryId,
            charges: sorted.length,
            imageKey,
            key,
            latestAt: bucket.latestAt,
            latestDay: bucket.latestDay,
            name,
            rows: sorted,
            share: total > 0 ? Math.min(1, spent / total) : 0,
            spent,
            unlabelled: key === UNLABELLED,
        };
    });
    return { expenses: kept.length, groups, total };
}

export function sortMerchantGroups(
    groups: readonly MerchantGroup[],
    sort: MerchantSort,
    locale: string
): MerchantGroup[] {
    const collator = new Intl.Collator(locale, { sensitivity: "base" });
    const direction = sort.desc ? -1 : 1;
    const byName = (left: MerchantGroup, right: MerchantGroup) => {
        if (left.unlabelled !== right.unlabelled) {
            return left.unlabelled ? 1 : -1;
        }
        return collator.compare(left.name, right.name);
    };
    const primary = (left: MerchantGroup, right: MerchantGroup) => {
        switch (sort.by) {
            case "frequency": {
                return left.charges - right.charges;
            }
            case "latest": {
                return left.latestAt - right.latestAt;
            }
            default: {
                return left.spent - right.spent;
            }
        }
    };
    return groups.toSorted(
        (left, right) =>
            primary(left, right) * direction ||
            right.spent - left.spent ||
            right.latestAt - left.latestAt ||
            byName(left, right)
    );
}
