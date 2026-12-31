import { describe, expect, it } from "vite-plus/test";

import { categoryMonthTotals } from "./category-month";
import type { CategoryMonthRow } from "./category-month";

const at = (iso: string) => new Date(iso);
const WINDOW = { end: at("2026-12-01T00:00:00.000Z"), start: at("2026-11-01T00:00:00.000Z") };

function row(overrides: Partial<CategoryMonthRow>): CategoryMonthRow {
    return {
        amount: 10,
        categoryId: "food",
        date: at("2026-11-15T12:00:00.000Z"),
        income: false,
        parentId: null,
        ...overrides,
    };
}

describe("categoryMonthTotals", () => {
    it("rolls a child's own rows into its parent and keeps the child's own sum", () => {
        const totals = categoryMonthTotals(
            [
                row({ amount: 100, categoryId: "home", parentId: null }),
                row({ amount: 30, categoryId: "utilities", parentId: "home" }),
                row({ amount: 20, categoryId: "utilities", parentId: "home" }),
                row({ amount: 40, categoryId: "food", parentId: null }),
            ],
            { ...WINDOW, income: false, removedId: null }
        );
        expect([...totals.byCategory]).toStrictEqual([
            ["home", 150],
            ["utilities", 50],
            ["food", 40],
        ]);
        expect(totals.uncategorized).toBe(0);
    });

    it("leaves out another kind and dates outside start <= date < end", () => {
        const totals = categoryMonthTotals(
            [
                row({ amount: 15, categoryId: "salary", income: true }),
                row({ amount: 5, date: WINDOW.start }),
                row({ amount: 7, date: WINDOW.end }),
                row({ amount: 9 }),
            ],
            { ...WINDOW, income: false, removedId: null }
        );
        expect([...totals.byCategory]).toStrictEqual([["food", 14]]);
        expect(totals.uncategorized).toBe(0);
    });

    it("keeps uncategorised money apart from category sums", () => {
        const totals = categoryMonthTotals(
            [
                row({ amount: 12, categoryId: null, parentId: null }),
                row({ amount: 8, categoryId: null, parentId: null }),
            ],
            { ...WINDOW, income: false, removedId: null }
        );
        expect([...totals.byCategory]).toStrictEqual([]);
        expect(totals.uncategorized).toBe(20);
    });

    it("takes a category being deleted out of every figure and leaves its children standing", () => {
        const totals = categoryMonthTotals(
            [
                row({ amount: 80, categoryId: "home" }),
                row({ amount: 20, categoryId: "utilities", parentId: "home" }),
                row({ amount: 0, categoryId: "home", unvalued: true }),
            ],
            { ...WINDOW, income: false, removedId: "home" }
        );
        expect([...totals.byCategory]).toStrictEqual([["utilities", 20]]);
        expect(totals.removed).toBe(80);
        expect(totals.exact).toBe(true);
    });
});
