import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { describe, expect, it } from "vite-plus/test";

import { monthPace, typicalByCategory } from "./balances-pace";

const TYPE = BUDGET_TYPE.month;
const JULY = { end: new Date(2026, 7, 1), start: new Date(2026, 6, 1) };

function spend(amount: number, date: Date, categoryId: string | null, parentId: string | null = null) {
    return { amount, categoryId, date, parentId } satisfies ExpenseContribution;
}

describe("monthPace", () => {
    it("projects the rest of a typical month onto what is spent so far", () => {
        // Every closed month spends on its 20th, after July's 9-day slice, so nothing is typical to date.
        const history = [0, 1, 2, 3, 4, 5].map((month) => spend(300, new Date(2026, month, 20), "rent"));
        const pace = monthPace({
            contributions: [...history, spend(100, new Date(2026, 6, 5), "rent")],
            month: JULY,
            now: new Date(2026, 6, 10),
            type: TYPE,
        });
        expect(pace).toStrictEqual({ delta: 100, projected: 400, spent: 100, typical: 300 });
    });

    it("says nothing on a single prior month", () => {
        const pace = monthPace({
            contributions: [spend(300, new Date(2026, 5, 20), "rent"), spend(100, new Date(2026, 6, 5), "rent")],
            month: JULY,
            now: new Date(2026, 6, 10),
            type: TYPE,
        });
        expect(pace).toBeNull();
    });

    it("counts a spend made at the very moment of a live month's cutoff", () => {
        // Logging a purchase at 12:00 and opening the header at 12:00 used to drop it, so today read empty.
        const now = new Date(2026, 6, 10, 12);
        const history = [0, 1, 2, 3, 4, 5].map((month) => spend(300, new Date(2026, month, 20), "rent"));
        const pace = monthPace({
            contributions: [...history, spend(100, now, "rent")],
            month: JULY,
            now,
            type: TYPE,
        });
        expect(pace?.spent).toBe(100);
    });
});

describe("typicalByCategory", () => {
    it("rolls a child into its parent and leaves the uncategorized key out", () => {
        const typicals = typicalByCategory(
            [
                spend(20, new Date(2026, 0, 4), "coffee", "food"),
                spend(30, new Date(2026, 0, 6), "dairy", "food"),
                spend(40, new Date(2026, 0, 9), "transport"),
                spend(100, new Date(2026, 0, 12), null),
                spend(40, new Date(2026, 1, 3), "coffee", "food"),
                spend(30, new Date(2026, 1, 7), "dairy", "food"),
            ],
            JULY,
            TYPE
        );
        expect(typicals.get("food")).toBe(60);
        expect(typicals.get("transport")).toBe(40);
        expect(typicals.has("coffee")).toBe(false);
        expect(typicals.has(null)).toBe(false);
    });

    it("keeps windows that start on the 15th aligned with the displayed month", () => {
        const typicals = typicalByCategory(
            [
                spend(50, new Date(2026, 5, 20), "coffee", "food"),
                spend(70, new Date(2026, 6, 1), "food"),
                spend(80, new Date(2026, 4, 20), "food"),
            ],
            { end: new Date(2026, 7, 15), start: new Date(2026, 6, 15) },
            TYPE
        );
        // June 20 and July 1 sit in the same June 15 to July 15 window; a calendar month would split them.
        expect(typicals.get("food")).toBe(100);
    });

    it("leaves a limited child's spend out of its parent's typical", () => {
        const typicals = typicalByCategory(
            [
                spend(20, new Date(2026, 0, 4), "coffee", "food"),
                spend(30, new Date(2026, 0, 6), "dairy", "food"),
                spend(40, new Date(2026, 1, 3), "coffee", "food"),
                spend(30, new Date(2026, 1, 7), "dairy", "food"),
            ],
            JULY,
            TYPE,
            null,
            new Set(["coffee"])
        );
        // Coffee has its own limit, so the parent's usual is dairy alone: 50 and 70 would double-count it.
        expect(typicals.get("food")).toBe(30);
        expect(typicals.has("coffee")).toBe(false);
    });
});
