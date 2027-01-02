import { and, asc, eq, isNull } from "drizzle-orm";

import type { Database } from "@/db/client";
import { categories } from "@/db/schema";

import type { Category, CategoryWithChildren } from "./categories-core";
import { useLiveQuery } from "./live-query";

export interface CategoryMetaRow {
    color: string | null;
    emoji: string | null;
    icon: string | null;
    name: string | null;
    parentId: string | null;
    preset: string | null;
}

// Never join these onto a transaction or budget query: `useLiveQuery` listens to one table, so a joined `parentId`
// goes stale and `contributesTo` credits spend to the old parent's budget while the legend updates.
export function useCategoryMeta(db: Database): Map<string, CategoryMetaRow> {
    const rows = useLiveQuery(categories, () =>
        db
            .select({
                color: categories.color,
                emoji: categories.emoji,
                icon: categories.icon,
                id: categories.id,
                name: categories.name,
                parentId: categories.parentId,
                preset: categories.preset,
            })
            .from(categories)
            .where(isNull(categories.deletedAt))
    );
    const byId = new Map<string, CategoryMetaRow>();
    for (const row of rows) {
        byId.set(row.id, {
            color: row.color,
            emoji: row.emoji,
            icon: row.icon,
            name: row.name,
            parentId: row.parentId,
            preset: row.preset,
        });
    }
    return byId;
}

export function useCategoriesByNamespace(db: Database, income: boolean): CategoryWithChildren[] {
    const rows = useLiveQuery(
        categories,
        () =>
            db
                .select()
                .from(categories)
                .where(and(eq(categories.income, income), isNull(categories.deletedAt)))
                .orderBy(asc(categories.sortOrder)),
        [income]
    );
    // Stable identities: the picker's rows are `memo`'d, so fresh parents re-render every keystroke.
    const parents = rows.filter((row) => row.parentId == null);
    const childrenByParent = new Map<string, Category[]>();
    for (const row of rows) {
        if (row.parentId != null) {
            const bucket = childrenByParent.get(row.parentId) ?? [];
            bucket.push(row);
            childrenByParent.set(row.parentId, bucket);
        }
    }
    return parents.map((parent) => ({
        ...parent,
        children: childrenByParent.get(parent.id) ?? [],
    }));
}
