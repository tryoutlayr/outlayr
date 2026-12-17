import { describe, expect, it } from "vite-plus/test";

import type { ResolvedReceipt } from "@/domain/receipt-scan";

import { firstEntryHref } from "./first-entry-seed";

const expense = {
    accountId: null,
    accountUnresolved: false,
    amount: 12.5,
    categoryId: "food",
    categoryUnresolved: false,
    currency: "USD",
    date: new Date("2026-11-26T12:00:00Z"),
    domain: null,
    income: false,
    merchant: "Corner Café",
    pendingCategory: null,
};

const receipt: ResolvedReceipt = {
    ...expense,
    currencySource: "printed",
    currencyUnresolved: false,
    items: [],
    paymentMethod: null,
    subtotal: null,
    tax: null,
    tip: null,
};

const seedOf = (draft: Parameters<typeof firstEntryHref>[0], currency: string) => {
    const href = firstEntryHref(draft, currency);
    return typeof href === "string" ? {} : href.params;
};

describe("firstEntryHref", () => {
    it("drops an amount the typed step would save in the wrong currency", () => {
        expect(seedOf({ ...receipt, currency: "EUR" }, "USD")).not.toHaveProperty("amount");
        expect(seedOf({ ...receipt, currencyUnresolved: true }, "USD")).not.toHaveProperty("amount");
    });

    it("keeps voice attribution when a foreign amount must be typed again", () => {
        const draft = {
            ...expense,
            details: null,
            kind: "entry",
            recurrence: null,
            spokenAccount: null,
        } as const;
        expect(seedOf(draft, "EUR")).toStrictEqual({ categoryId: "food", merchant: "Corner Café", source: "voice" });
        expect(seedOf(draft, "USD")).toMatchObject({ amount: "12.5", source: "voice" });
    });

    it("leaves an income receipt out of the expense-only typed step", () => {
        expect(seedOf({ ...receipt, income: true }, "USD")).toStrictEqual({});
    });
});
