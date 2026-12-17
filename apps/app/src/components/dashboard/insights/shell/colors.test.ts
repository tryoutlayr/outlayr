import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../../lib/dashboard-series-ledger";
import { categoryRow, transactionRow } from "../../../../lib/test-ledger";
import { categoryColorsOf } from "./colors";

const NOW = Date.parse("2026-10-20T15:00:00Z");

const entry = (id: string, categoryId: string) =>
    transactionRow({
        accountId: "a",
        amount: 10,
        amountUsd: 10,
        categoryId,
        date: NOW,
        day: NOW,
        localId: id,
    });

const books = (transactions: LedgerBooks["transactions"], categories: LedgerBooks["categories"]): LedgerBooks => ({
    accounts: [],
    appMeta: [{ key: "timeZone", value: "UTC" }],
    budgetPlans: [],
    budgets: [],
    categories,
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    savingsGoals: [],
    transactionSplits: [],
    transactions,
    transfers: [],
});

const ledger = prepareLedger(
    books(
        [entry("one", "first"), entry("two", "second"), entry("three", "child")],
        [
            categoryRow({ color: "#456789", localId: "first", name: "First" }),
            categoryRow({ color: "#456789", localId: "second", name: "Second" }),
            categoryRow({ color: "#123456", localId: "child", name: "Child", parentId: "second" }),
        ]
    ),
    NOW
);

describe("categoryColorsOf", () => {
    it("keeps one resolved colour per ledger category even when their own colours repeat", () => {
        const colorOf = categoryColorsOf(ledger);
        expect(colorOf("first")).not.toBe(colorOf("second"));
        expect(colorOf("first")).toBe(categoryColorsOf(ledger)("first"));
    });

    it("gives a subcategory its parent's colour and unknown ids the neutral", () => {
        const colorOf = categoryColorsOf(ledger);
        expect(colorOf("child")).toBe(colorOf("second"));
        expect(colorOf(null)).toBe("var(--color-app-strong)");
        expect(colorOf("missing")).toBe("var(--color-app-strong)");
    });
});
