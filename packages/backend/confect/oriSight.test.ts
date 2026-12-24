import { describe, expect, it } from "vite-plus/test";

import { paymentDraft } from "./lib/oriSight";
import type { SightOutput } from "./lib/oriSight";

const context = { accounts: ["Banesco"], categoryTree: [], currency: "USD", today: "2026-09-03" };

const sight: SightOutput = {
    accountName: "",
    amount: 500,
    categoryName: "",
    concept: "",
    currency: "VES",
    date: "2026-09-02",
    kind: "payment",
    name: "Carlos",
    parentCategoryName: "",
    received: false,
};

describe("a payment screenshot", () => {
    it("keeps the currency it shows", () => {
        expect(paymentDraft(sight, context)).toMatchObject({ accountName: null, amount: 500, currency: "VES" });
    });

    it("never falls back to the ledger's currency", () => {
        expect(paymentDraft({ ...sight, currency: "" }, context)).toBeNull();
        expect(paymentDraft({ ...sight, currency: "XYZ" }, context)).toBeNull();
    });
});
