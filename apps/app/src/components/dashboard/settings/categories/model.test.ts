import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { describe, expect, it } from "vite-plus/test";

import { categoryPush, reorderedCategories } from "../../../../lib/category-writes";
import { categoryBudget } from "../../../../lib/dashboard-series";
import { prepareLedger, UNCATEGORIZED_ID } from "../../../../lib/dashboard-series-ledger";
import type { LedgerRow } from "../../../../lib/dashboard-series-ledger";
import { periodOf } from "../../../../lib/dashboard-series-period";
import { budgetRow, categoryRow, ledgerBooks, transactionRow } from "../../../../lib/test-ledger";
import { categoryDeleteCheck, categoryProblem, categoryFigures, categoryTree, limitFigures } from "./model";
import type { Category } from "./model";

const category = (localId: string, extra: Partial<Category> = {}): Category =>
    Object.assign(
        categoryRow({
            color: "#B56858",
            dateCreated: 1,
            deviceId: "phone",
            icon: `icon-${localId}`,
            localId,
            name: localId,
            seq: 3,
            updatedAt: 2,
        }),
        { $key: `id-${localId}`, $origin: "remote" },
        extra
    );

it("retries an order with current names and drops it after a sibling changes", () => {
    const scope = category("a", { sortOrder: 0 });
    const renamed = { ...scope, name: "New name" };
    const second = category("b", { sortOrder: 1 });
    const order = ["b", "a"];
    expect(reorderedCategories([renamed, second], scope, order, 3)).toMatchObject([
        { fields: { sortOrder: 0 }, localId: "b" },
        { fields: { name: "New name", sortOrder: 1 }, localId: "a" },
    ]);
    expect(reorderedCategories([renamed, second, category("c")], scope, order, 3)).toBeNull();
    expect(reorderedCategories([renamed, { ...second, parentId: "a" }], scope, order, 3)).toBeNull();
});

describe("checking a category", () => {
    const rows = [
        category("Food", { emoji: "🍎️", icon: null, name: "Food" }),
        category("Rent", { icon: "Home01", name: "Rent" }),
        category("Pay", { icon: "MoneyBag01", income: true, name: "Pay" }),
        category("Old", { deletedAt: 3, icon: "Bus01", name: "Old" }),
    ];
    const draft = { emoji: null, icon: "Bus01", income: false, name: "Transit" };

    it("collides across the namespace ignoring case and emoji presentation, never with deleted rows", () => {
        expect(categoryProblem(rows, { ...draft, name: "RENT" }, null)).toBe("duplicateName");
        expect(categoryProblem(rows, { ...draft, icon: "Home01" }, null)).toBe("duplicateIcon");
        expect(categoryProblem(rows, { ...draft, emoji: "🍎", icon: null }, null)).toBe("duplicateEmoji");
        expect(categoryProblem(rows, { ...draft, icon: "Home01", name: "rent" }, null)).toBe("duplicate");
        expect(categoryProblem(rows, draft, null)).toBeNull();
        expect(categoryProblem(rows, { ...draft, icon: "MoneyBag01", name: "Pay" }, null)).toBeNull();
    });
});

describe("the category list", () => {
    it("pushes a row from the table without the tree's children, which sync.push rejects", () => {
        const [node] = categoryTree([category("a"), category("a1", { parentId: "a" })], false);
        expect(node && Object.keys(categoryPush(node).fields)).not.toContain("children");
    });
});

describe("a category's share", () => {
    const row = (id: string, day: string, amount: number, fields: Partial<LedgerRow> = {}): LedgerRow => ({
        accountId: "chase",
        amount,
        at: 0,
        categoryId: null,
        currency: "USD",
        day,
        feeFor: null,
        id,
        income: false,
        installment: null,
        key: id,
        note: "",
        original: amount,
        parentId: null,
        topId: UNCATEGORIZED_ID,
        unvalued: false,
        ...fields,
    });
    const december = periodOf("2026-12", 1);

    it("divides by the whole period, so uncategorized spending lowers the share", () => {
        const rows = [
            row("food", "2026-12-02", 10, { categoryId: "food", topId: "food" }),
            row("loose", "2026-12-03", 90),
            row("older", "2026-11-03", 500, { categoryId: "food", topId: "food" }),
        ];
        // SAFETY: fixtures carry only the fields categoryFigures reads.
        const ledger = {
            currency: "USD",
            firstDayOfMonth: 1,
            parts: rows,
            rows,
            spending: { parts: rows, rows },
            today: "2026-12-31",
        } as never;

        expect(categoryFigures(ledger, category("food"), december).share).toBeCloseTo(0.1);
    });
});

describe("a category's limit", () => {
    const entry = (localId: string, day: string, amount: number, categoryId: string | null = "food") =>
        transactionRow({
            accountId: "chase",
            amount,
            amountUsd: amount,
            categoryId,
            date: Date.parse(`${day}T12:00:00Z`),
            day: Date.parse(`${day}T00:00:00Z`),
            localId,
        });
    const read = (fields: Partial<Parameters<typeof budgetRow>[0]> = {}) => {
        const ledger = prepareLedger(
            ledgerBooks({
                appMeta: [{ key: "timeZone", value: "UTC" }],
                budgets: [
                    budgetRow({
                        amount: 120,
                        amountUsd: 120,
                        categoryId: "food",
                        localId: "food-limit",
                        startDate: Date.parse("2026-11-02T00:00:00Z"),
                        type: BUDGET_TYPE.week,
                        ...fields,
                    }),
                ],
                categories: [category("food")],
                transactions: [
                    entry("fall", "2026-11-05", 40),
                    entry("first", "2026-12-01", 70),
                    entry("last", "2026-12-29", 30),
                    entry("loose", "2026-12-30", 10, null),
                ],
            }),
            Date.parse("2026-12-31T15:00:00Z")
        );
        const december = periodOf("2026-12", 1);
        const budget = categoryBudget(ledger, "food", december);
        if (!budget) {
            throw new Error("no budget");
        }
        return { budget, december, ledger };
    };

    it("shares an open yearly budget's spending so far, not what is spent after the month on screen", () => {
        const { ledger } = read({ startDate: Date.parse("2026-01-01T00:00:00Z"), type: BUDGET_TYPE.year });
        const november = periodOf("2026-11", 1);
        const budget = categoryBudget(ledger, "food", november);
        const figures = categoryFigures(ledger, category("food"), november, budget);
        expect(figures).toMatchObject({ share: 1, spent: 40 });
    });

    it("shows a limit no rate converts as it was set, never as zero with nothing left", () => {
        const { budget } = read({ amount: 900, amountUsd: null, currency: "KPW" });
        expect(limitFigures(budget, "USD")).toStrictEqual({ left: null, limit: { amount: 900, currency: "KPW" } });
    });

    it("sits beside the spending of the budget's own week, not of the month on screen", () => {
        const { budget, december, ledger } = read();
        const figures = categoryFigures(ledger, category("food"), december, budget);
        expect(figures).toMatchObject({ count: 2, share: 0.75, spent: 30 });
        expect(figures.months.at(-1)?.amount).toBe(100);
    });
});

describe("checking a category delete", () => {
    const entry = (localId: string, categoryId: string, extra = {}) => ({
        accountId: undefined,
        categoryId,
        deletedAt: null,
        localId,
        updatedAt: 2,
        ...extra,
    });
    const books = (extra: Record<string, unknown[]> = {}) => ({
        budgets: [],
        categories: [category("food"), category("coffee", { parentId: "food" }), category("rent")],
        installmentAllocations: [],
        installmentPlans: [],
        installments: [],
        outsidePayments: [],
        transactions: [entry("t1", "coffee"), entry("t2", "rent", { deletedAt: 9 })],
        transfers: [],
        ...extra,
    });
    // SAFETY: fixtures carry only the fields deletion reads.
    const check = (id: string, extra?: Record<string, unknown[]>) => categoryDeleteCheck(books(extra) as never, id);

    it("blocks a subcategory with entries and points Transactions at its parent", () => {
        expect(check("coffee")).toMatchObject({ entries: 1, filterId: "food", linked: 1 });
    });

    it("lets a category whose entries are all deleted go, and its subcategory's entries don't block it", () => {
        expect(check("rent")).toMatchObject({ entries: 0, last: false, linked: 0 });
        expect(check("food")).toMatchObject({ children: 1, entries: 0, filterId: "food", last: false, linked: 0 });
    });

    it("marks the last category on its side as protected", () => {
        const single = books({ categories: [category("food")] });
        // SAFETY: fixtures carry only the fields deletion reads.
        expect(categoryDeleteCheck(single as never, "food")?.last).toBe(true);
        const two = books({ categories: [category("food"), category("pay", { income: true })] });
        // SAFETY: fixtures carry only the fields deletion reads.
        expect(categoryDeleteCheck(two as never, "food")?.last).toBe(true);
        // SAFETY: fixtures carry only the fields deletion reads.
        expect(categoryDeleteCheck(two as never, "pay")?.last).toBe(true);
    });

    it("changes its stamp when a budget or subcategory lands after the confirm was shown", () => {
        const shown = check("food")?.stamp;
        const budget = { amount: 300, categoryId: "food", deletedAt: null, localId: "b1" };
        expect(check("food", { budgets: [budget] })?.stamp).not.toBe(shown);
        expect(
            check("food", {
                categories: [
                    category("food"),
                    category("coffee", { parentId: "food" }),
                    category("tea", { parentId: "food" }),
                ],
            })?.stamp
        ).not.toBe(shown);
        expect(check("food")?.stamp).toBe(shown);
    });
});
