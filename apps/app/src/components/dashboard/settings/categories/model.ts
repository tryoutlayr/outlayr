import { capitalizeCategoryName, detectCategoryCollision } from "@outlayr/money/category-rules";

import type { LedgerBooks } from "@/lib/ledger-books";

import { deletionOf, liveCategories } from "../../../../lib/category-writes";
import type { CategoryBudget } from "../../../../lib/dashboard-series";
import { foldParts, partsOf, rowsOf, total, UNCATEGORIZED_ID } from "../../../../lib/dashboard-series-ledger";
import type { Ledger, LedgerRow } from "../../../../lib/dashboard-series-ledger";
import { periodOf, shiftPeriodKey } from "../../../../lib/dashboard-series-period";
import type { Period } from "../../../../lib/dashboard-series-period";

export type Category = LedgerBooks["categories"][number];

export interface CategoryNode extends Category {
    children: Category[];
}

export const MAX_EXPENSE_CATEGORIES = 24;
export const INCOME_COLOR = "#3FD99B";

const NO_SCOPE = { accounts: [] };
const MONTHS_CHARTED = 5;
const MONTHS_COMPARED = 3;

export function categoryTree(rows: readonly Category[], income: boolean): CategoryNode[] {
    const sorted = liveCategories(rows)
        .filter((row) => row.income === income)
        .toSorted((a, b) => a.sortOrder - b.sortOrder);
    return sorted
        .filter((row) => row.parentId === null)
        .map((parent) => ({ ...parent, children: sorted.filter((row) => row.parentId === parent.localId) }));
}

export type CategoryProblem =
    | "duplicate"
    | "duplicateEmoji"
    | "duplicateIcon"
    | "duplicateName"
    | "incomplete"
    | "missingIcon"
    | "missingName";

export function categoryProblem(
    rows: readonly Category[],
    draft: { emoji: string | null; icon: string | null; income: boolean; name: string },
    stored: Pick<Category, "emoji" | "icon" | "localId"> | null
): CategoryProblem | null {
    const name = capitalizeCategoryName(draft.name);
    const symbolMissing = !(draft.icon || draft.emoji);
    const symbolRequired = stored === null || Boolean(stored.icon || stored.emoji);
    if (name === "") {
        return symbolMissing && symbolRequired ? "incomplete" : "missingName";
    }
    if (symbolMissing && symbolRequired) {
        return "missingIcon";
    }
    const siblings = liveCategories(rows).filter(
        (row) => row.income === draft.income && row.localId !== stored?.localId
    );
    return detectCategoryCollision({ emoji: draft.emoji ?? "", icon: draft.icon ?? "", name }, siblings);
}

export interface CategoryFigures {
    allTime: number;
    count: number;
    months: readonly { amount: number; key: string }[];
    parts: readonly LedgerRow[];
    rows: readonly LedgerRow[];
    share: number;
    spent: number;
    typical: number | null;
}

type Span = Pick<Period, "from" | "to">;

const within = (rows: readonly LedgerRow[], { from, to }: Span) =>
    rows.filter((row) => row.day >= from && row.day <= to);

const shareOf = (ledger: Pick<Ledger, "currency">, pool: readonly LedgerRow[], span: Span, spent: number) => {
    const everything = total(ledger, within(pool, span));
    return everything > 0 ? spent / everything : 0;
};

/** With a budget, `spent` and `share` cover its own window, so they read against its limit; the rest is the month. */
export function categoryFigures(
    ledger: Ledger,
    category: Category,
    period: Period,
    budget: CategoryBudget | null = null
): CategoryFigures {
    const pool = rowsOf(ledger, NO_SCOPE, category.income);
    const inCategory = (row: LedgerRow) =>
        category.parentId === null ? row.topId === category.localId : row.categoryId === category.localId;
    const mine = partsOf(ledger, NO_SCOPE, category.income).filter(inCategory);
    const filed = ledger.parts.filter((row) => row.income === category.income && inCategory(row));
    const rows = foldParts(within(mine, period));
    // `budget.spent` stops at the end of the period on screen, so what it is a share of stops there too.
    const through = period.to < ledger.today ? period.to : ledger.today;
    const span = budget ? { from: budget.from, to: budget.to < through ? budget.to : through } : period;
    const spent = budget ? budget.spent : total(ledger, within(mine, period));
    const firstDay = mine.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);
    const months = Array.from({ length: MONTHS_CHARTED }, (_, index) => {
        const each = periodOf(shiftPeriodKey(period.key, index + 1 - MONTHS_CHARTED), ledger.firstDayOfMonth);
        return { amount: total(ledger, within(mine, each)), from: each.from, key: each.key };
    });
    const compared = months.slice(-1 - MONTHS_COMPARED, -1).filter((month) => month.from >= firstDay);
    return {
        allTime: new Set(filed.map((row) => row.id)).size,
        count: rows.length,
        months,
        parts: within(mine, period),
        rows: rows.toSorted((a, b) => b.at - a.at),
        share: shareOf(ledger, pool, span, spent),
        spent,
        typical:
            compared.length === 0 ? null : compared.reduce((sum, month) => sum + month.amount, 0) / compared.length,
    };
}

/** What a category's limit reads: as it was set, with nothing left to say, when no rate converts it. */
export const limitFigures = (budget: CategoryBudget, currency: string) =>
    budget.ownLimit
        ? { left: null, limit: budget.ownLimit }
        : { left: budget.remaining, limit: { amount: budget.limit, currency } };

export interface CategoryLine {
    entries: number;
    spent: number;
}

const idsOf = (row: LedgerRow) =>
    [...new Set([row.topId, row.categoryId])].filter((id) => id !== null).filter((id) => id !== UNCATEGORIZED_ID);

export function categoryLines(ledger: Ledger, income: boolean, period: Period) {
    const lines = new Map<string, { ids: Set<string>; rows: LedgerRow[] }>();
    const lineOf = (id: string) => {
        const line = lines.get(id) ?? { ids: new Set<string>(), rows: [] };
        lines.set(id, line);
        return line;
    };
    for (const row of ledger.parts) {
        if (row.income === income) {
            for (const id of idsOf(row)) {
                lineOf(id).ids.add(row.id);
            }
        }
    }
    for (const row of within(partsOf(ledger, NO_SCOPE, income), period)) {
        for (const id of idsOf(row)) {
            lineOf(id).rows.push(row);
        }
    }
    return new Map(
        [...lines].map(([id, line]): [string, CategoryLine] => [
            id,
            { entries: line.ids.size, spent: total(ledger, line.rows) },
        ])
    );
}

/**
 * What deleting a category would do right now. Entries filed under it block the delete: they would go with it.
 * `stamp` changes with anything the confirmation describes, so a confirm given before a change never applies.
 */
export function categoryDeleteCheck(books: Parameters<typeof deletionOf>[0], id: string) {
    const deletion = deletionOf(books, id);
    if (!deletion) {
        return null;
    }
    const { budgets, children, entries, taken, target } = deletion;
    const linked = entries.length + taken.transactions.length + taken.transfers.length + taken.installmentPlans.length;
    const parent = target.parentId
        ? liveCategories(books.categories).find((row) => row.localId === target.parentId)
        : undefined;
    const stamp = [
        target.updatedAt,
        ...children.map((row) => `c:${row.localId}`).toSorted(),
        ...budgets.map((row) => `b:${row.localId}`).toSorted(),
    ].join("|");
    const sameSide = liveCategories(books.categories).filter((row) => row.income === target.income).length;
    return {
        budget: budgets.length > 0,
        children: children.length,
        deletion,
        entries: entries.length,
        // Transactions filters by top-level category: a subcategory's entries list under its parent, or under
        // Uncategorized when that parent is gone, as the ledger files them.
        filterId: parent?.localId ?? (target.parentId ? UNCATEGORIZED_ID : target.localId),
        last: sameSide <= 1,
        linked,
        parent: parent ?? null,
        stamp,
        target,
    };
}

export type CategoryDeleteCheck = NonNullable<ReturnType<typeof categoryDeleteCheck>>;
