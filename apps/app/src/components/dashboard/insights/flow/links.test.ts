import { describe, expect, it } from "vite-plus/test";

import { periodOf } from "@/lib/dashboard-series-period";

import { spanLinkOf, transactionsSearchOf } from "./links";

describe("evidence transaction links", () => {
    // The old link used the dashboard month, so a past Insights span opened Transactions on this month instead.
    it("keeps a December selection's dates while viewing in January", () => {
        const span = periodOf("2026-12", 1);
        const link = transactionsSearchOf({
            accounts: ["a"],
            category: "food",
            ...spanLinkOf(span, "2027-01-15"),
            type: "expenses",
        });

        expect(link).toEqual({
            accounts: "a",
            category: "food",
            from: "2026-12-01",
            to: "2026-12-31",
            type: "expenses",
        });
    });

    it("carries a merchant and tag instead of dropping them or falling back to a category", () => {
        const span = periodOf("2026-12", 1);
        const link = transactionsSearchOf({
            accounts: [],
            ...spanLinkOf(span, "2027-01-15"),
            merchants: ["Café, Centro"],
            tags: "tag-1",
            type: "income",
        });

        expect(link.merchant).toBe("Caf%C3%A9%2C%20Centro");
        expect(link.tags).toBe("tag-1");
        expect(link.category).toBeUndefined();
        expect(link.accounts).toBeUndefined();
    });

    it("keeps every raw merchant spelling in a merged group so Café and Cafe both match", () => {
        const link = transactionsSearchOf({
            accounts: [],
            category: null,
            from: "2026-12-01",
            merchants: ["Café", "Cafe"],
            to: "2026-12-31",
            type: "expenses",
        });

        expect(link.merchant).toBe("Caf%C3%A9,Cafe");
    });
});
