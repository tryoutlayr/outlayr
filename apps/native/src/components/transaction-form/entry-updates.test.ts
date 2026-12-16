import { describe, expect, it } from "vite-plus/test";

import { entryUpdates } from "./entry-updates";

const opened = {
    accountId: null,
    amount: 50.5,
    categoryId: null,
    currency: null,
    customColor: null,
    date: new Date(0),
    details: null,
    emoji: null,
    exchangeRate: null,
    exchangeRateType: null,
    icon: null,
    imageColor: null,
    imageUri: null,
    income: false,
    note: "GOOGLE *ADS",
    paidVia: null,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: 0,
    reminderLeadDays: null,
    uncleared: false,
    updatedAt: new Date(1),
};
const enriched = {
    ...opened,
    categoryId: "ads",
    date: new Date(0),
    details: opened.note,
    imageUri: "file:///logo.png",
    note: "Google Ads",
    updatedAt: new Date(3),
};

describe("entryUpdates", () => {
    it("adopts the saved category and drops its pending suggestion even with an edited amount", () => {
        expect(entryUpdates(opened, enriched, 2, new Set(["amount"]))).toStrictEqual(
            new Set(["category", "pendingCategory", "merchant", "merchantSeed", "details", "identity"])
        );
    });

    it("keeps a picked category and the inline merchant while accepting the logo and details", () => {
        expect(entryUpdates(opened, enriched, 2, new Set(["category", "merchant"]))).toStrictEqual(
            new Set(["details", "identity"])
        );
    });

    it("preserves a custom icon and typed details when enrichment renames the merchant", () => {
        expect(entryUpdates(opened, enriched, 2, new Set(["identity", "details"]))).toStrictEqual(
            new Set(["category", "pendingCategory", "merchant", "merchantSeed"])
        );
    });

    it("ignores a write the sheet already accounted for", () => {
        expect(entryUpdates(opened, enriched, 3, new Set())).toBeNull();
        expect(entryUpdates(opened, enriched, null, new Set())).toBeNull();
    });

    it("keeps an edited amount in its own currency when another device changes the currency", () => {
        const repriced = { ...enriched, currency: "JPY", exchangeRate: 150, updatedAt: new Date(4) };
        expect(entryUpdates(enriched, repriced, 3, new Set(["amount"]))).toStrictEqual(new Set());
    });

    it("leaves local suggestions alone when a later correction only changes the amount", () => {
        const corrected = { ...enriched, amount: 51, updatedAt: new Date(4) };
        expect(entryUpdates(enriched, corrected, 3, new Set())).toStrictEqual(new Set(["amount"]));
    });
});
