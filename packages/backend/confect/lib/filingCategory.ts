import * as Effect from "effect/Effect";

import { DatabaseReader, DatabaseWriter } from "../_generated/services";
import categoriesTable from "../_generated/tables/categories";
import { fold, keyedLocalId } from "../mcpEntries";
import { BANK_DEVICE_ID } from "./filingDevices";

export interface Remembered {
    categoryId: string;
    date: number;
}

export const categoryMemory = (
    rows: readonly {
        date: number;
        deletedAt: number | null;
        categoryId: string | null;
        income: boolean;
        note: string;
    }[]
) => {
    const remembered = new Map<string, Remembered>();
    for (const row of rows) {
        if (row.deletedAt !== null || row.categoryId === null) {
            continue;
        }
        const key = `${row.income ? "in" : "out"}:${fold(row.note)}`;
        const best = remembered.get(key);
        if (best === undefined || row.date > best.date) {
            remembered.set(key, { categoryId: row.categoryId, date: row.date });
        }
    }
    return remembered;
};

export interface FilingCategory {
    income: boolean;
    localId: string;
    name: string | null;
    parentId: string | null;
    sortOrder: number;
}

interface CategoryFiling {
    categories: FilingCategory[];
    filed: { written: number };
    now: number;
    seq: number;
    userId: string;
}

export const createCategory = Effect.fn("FilingCategory.createCategory")(function* createCategory(
    filing: CategoryFiling,
    income: boolean
) {
    const localId = yield* keyedLocalId(filing.userId, `bank-category:${income ? "income" : "expense"}`);
    const name = income ? "Income" : "Expenses";
    const known = yield* (yield* DatabaseReader)
        .table(categoriesTable)
        .get("by_user_and_localId", filing.userId, localId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    // The id is the row's sync key, so a second row with it would collide; a live one is reused as the user left it.
    if (known !== null && known.deletedAt === null) {
        const category = {
            income: known.income,
            localId,
            name: known.name,
            parentId: known.parentId,
            sortOrder: known.sortOrder,
        };
        filing.categories.push(category);
        return category;
    }
    const sortOrder = filing.categories.reduce((highest, candidate) => Math.max(highest, candidate.sortOrder), -1) + 1;
    const row = {
        color: null,
        dateCreated: null,
        deletedAt: null,
        deviceId: BANK_DEVICE_ID,
        emoji: null,
        icon: null,
        income,
        localId,
        name,
        parentId: null,
        seq: filing.seq + filing.filed.written,
        sortOrder,
        updatedAt: filing.now,
        userId: filing.userId,
    };
    const writer = yield* DatabaseWriter;
    yield* known === null
        ? writer.table(categoriesTable).insert(row)
        : writer.table(categoriesTable).patch(known._id, {
              deletedAt: null,
              deviceId: BANK_DEVICE_ID,
              income,
              name,
              parentId: null,
              restoredAt: filing.now,
              seq: row.seq,
              sortOrder,
              updatedAt: filing.now,
          });
    filing.filed.written += 1;
    const category = { income, localId, name, parentId: null, sortOrder };
    filing.categories.push(category);
    return category;
});
