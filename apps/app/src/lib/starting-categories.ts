import { seedsToRestore } from "@outlayr/money/category-rules";
import type { DbClient } from "@tanstack/react-db";

import { withId } from "./account-writes";
import { categoryPush, seededCategories } from "./category-writes";
import type { LedgerBooks } from "./ledger-books";
import { ledgerBooks } from "./ledger-db";
import { pushRows } from "./ledger-write";

// Older than any edit, so a rename, an order or a delete still waiting on a phone wins over a row put back here.
const OLDEST = 0;

function namesCategory(books: LedgerBooks, id: string) {
    return (
        [books.transactions, books.transactionSplits, books.budgets, books.budgetPlans].some((rows) =>
            rows.some((row) => row.deletedAt === null && row.categoryId === id)
        ) ||
        books.categories.some((row) => row.deletedAt === null && row.parentId === id) ||
        // Rules and saved views name categories inside a setting.
        books.appMeta.some((row) => row.value?.includes(id))
    );
}

/** A phone could start an account without uploading its starting categories; see `docs/internals/convex-sync.md` §5. */
export async function restoreStartingCategories(db: DbClient, labelOf: (preset: string) => string) {
    const books = ledgerBooks(db);
    const owed = seedsToRestore(
        withId(seededCategories(labelOf, OLDEST)),
        withId(books.categories).map((row) => ({ ...row, live: row.deletedAt === null })),
        (id) => namesCategory(books, id)
    );
    await pushRows(db, owed.map(categoryPush));
}
