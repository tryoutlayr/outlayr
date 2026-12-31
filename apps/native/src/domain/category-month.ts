export interface CategoryMonthRow {
    amount: number;
    categoryId: string | null;
    date: Date;
    income: boolean;
    parentId: string | null;
    /** No rate reaches the display currency, so `amount` is 0. */
    unvalued?: boolean;
}

export interface CategoryMonthTotals {
    /** Each category's own amount plus its children's, keyed by category id. */
    byCategory: Map<string, number>;
    /** False when a row had no rate, so the sums leave it out. */
    exact: boolean;
    /** What `removedId` held itself. Its rows are in no other figure. */
    removed: number;
    /** Amounts filed under no category. */
    uncategorized: number;
}

/**
 * One kind's totals for the window `[start, end)`, with children rolled into their parent. `removedId` is a category
 * whose delete can still be undone: its entries go with it and its children stand alone.
 */
export function categoryMonthTotals(
    rows: readonly CategoryMonthRow[],
    { end, income, removedId, start }: { end: Date; income: boolean; removedId: string | null; start: Date }
): CategoryMonthTotals {
    const byCategory = new Map<string, number>();
    let exact = true;
    let removed = 0;
    let uncategorized = 0;
    const from = start.getTime();
    const to = end.getTime();
    for (const row of rows) {
        const time = row.date.getTime();
        if (row.income !== income || time < from || time >= to) {
            continue;
        }
        if (removedId !== null && row.categoryId === removedId) {
            removed += row.amount;
            continue;
        }
        exact &&= !row.unvalued;
        if (row.categoryId === null) {
            uncategorized += row.amount;
            continue;
        }
        byCategory.set(row.categoryId, (byCategory.get(row.categoryId) ?? 0) + row.amount);
        if (row.parentId !== null && row.parentId !== removedId) {
            byCategory.set(row.parentId, (byCategory.get(row.parentId) ?? 0) + row.amount);
        }
    }
    return { byCategory, exact, removed, uncategorized };
}
