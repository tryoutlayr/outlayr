import { describe, expect, it } from "vite-plus/test";

import { parseQuickExpense } from "./quick-expense-parser";

describe("quick expense", () => {
    it("keeps multi-word names and interprets separators in the ledger's number locale", () => {
        expect(parseQuickExpense("  Lunch 12 ", "USD", "en-US")).toMatchObject({ amount: 12, note: "Lunch" });
        expect(parseQuickExpense("Coffee 4.50", "USD", "en-US")?.amount).toBe(4.5);
        expect(parseQuickExpense("Café con leche 1.234,56", "EUR", "de-DE")).toMatchObject({
            amount: 1234.56,
            note: "Café con leche",
        });
    });

    it("does not save a partial, ambiguous, out-of-range or signed amount as a different expense", () => {
        for (const line of [
            "Coffee 4.",
            "Coffee 4,50",
            "Coffee 1 200",
            "Coffee -12",
            "Coffee - 12",
            "Coffee 0",
            "12",
            "Coffee 9007199254740992",
        ]) {
            expect(parseQuickExpense(line, "USD", "en-US")).toBeNull();
        }
        expect(parseQuickExpense("Coffee 4.50", "JPY", "en-US")).toBeNull();
        expect(parseQuickExpense("Coffee 4.501", "KWD", "en-US")?.amount).toBe(4.501);
    });
});
