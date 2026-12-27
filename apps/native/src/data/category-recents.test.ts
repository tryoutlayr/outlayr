import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";

import { frequentCategoryIdsQuery, recentCategoryIdsQuery } from "./category-recents";

let clock = 0;

function nextTick(): number {
    clock += 1;
    return clock;
}

function log(
    db: Database,
    categoryId: string | null,
    options: { income?: boolean; deleted?: boolean; at?: number } = {}
): void {
    const at = options.at ?? nextTick();
    const date = new Date(at * 1000);
    if (categoryId != null) {
        db.insert(categories)
            .values({
                id: categoryId,
                income: options.income ?? false,
                name: categoryId,
                sortOrder: 0,
                updatedAt: date,
            })
            .onConflictDoNothing()
            .run();
    }
    db.insert(transactions)
        .values({
            amount: 10,
            categoryId,
            date,
            day: date,
            deletedAt: options.deleted === true ? date : null,
            id: `tx-${at}-${categoryId ?? "none"}`,
            income: options.income ?? false,
            month: date,
            note: "",
            updatedAt: date,
        })
        .run();
}

function ids(db: Database, income: boolean): string[] {
    return recentCategoryIdsQuery(db, income)
        .all()
        .map((row) => row.categoryId)
        .filter((id): id is string => id != null);
}

beforeEach(() => {
    clock = 0;
});

describe("recentCategoryIdsQuery", () => {
    it("lists a category once, ranked by its newest transaction", () => {
        const db = migratedDatabase();
        log(db, "groceries");
        log(db, "rent");
        log(db, "groceries");
        expect(ids(db, false)).toStrictEqual(["groceries", "rent"]);
    });

    it("ignores soft-deleted transactions", () => {
        const db = migratedDatabase();
        log(db, "rent");
        log(db, "groceries", { deleted: true });
        expect(ids(db, false)).toStrictEqual(["rent"]);
    });

    it("keeps the two namespaces apart", () => {
        const db = migratedDatabase();
        log(db, "groceries", { income: false });
        log(db, "paycheck", { income: true });
        expect(ids(db, false)).toStrictEqual(["groceries"]);
        expect(ids(db, true)).toStrictEqual(["paycheck"]);
    });
});

describe("frequentCategoryIdsQuery", () => {
    const DAY = 86_400;
    const now = 200 * DAY;

    function frequent(db: Database): (string | null)[] {
        return frequentCategoryIdsQuery(db, false, now * 1000)
            .all()
            .map((row) => row.categoryId);
    }

    it("ranks by uses in the last 90 days, not by the latest one", () => {
        const db = migratedDatabase();
        log(db, "coffee", { at: now - 20 * DAY });
        log(db, "coffee", { at: now - 19 * DAY });
        log(db, "pets", { at: now - DAY });
        for (const back of [120, 121, 122]) {
            log(db, "travel", { at: now - back * DAY });
        }
        for (const ahead of [5, 6, 7]) {
            log(db, "rent", { at: now + ahead * DAY });
        }
        expect(frequent(db)).toStrictEqual(["coffee", "pets"]);
    });

    it("counts neither deleted entries nor income", () => {
        const db = migratedDatabase();
        log(db, "coffee", { at: now - DAY });
        log(db, "pets", { at: now - 2 * DAY, deleted: true });
        log(db, "salary", { at: now - 3 * DAY, income: true });
        expect(frequent(db)).toStrictEqual(["coffee"]);
    });
});
