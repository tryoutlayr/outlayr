import { fixedOffset } from "@outlayr/money/ledger-zone";
import { describe, expect, it } from "vite-plus/test";

import { purchaseInInstallments } from "./plan-writes";
import type { PurchaseDraft } from "./plan-writes";

const NOW = Date.UTC(2026, 10, 8, 15);
const DAY = 86_400_000;
const HOUR = 3_600_000;

const NOTHING_PAID = { linked: [], outside: [] };

function rows(paid: PurchaseDraft["paid"] = NOTHING_PAID, offsetAt = fixedOffset(0)) {
    let next = 0;
    return purchaseInInstallments(
        { books: { exchangeRates: [] }, offsetAt },
        {
            accountId: "card",
            categoryId: null,
            categoryName: null,
            currency: "USD",
            name: "Sony headphones",
            paid,
            price: 600,
            purchasedAt: NOW - 30 * DAY,
            schedule: [
                { amount: 100, dueDate: new Date(NOW - 30 * DAY), sequence: 0 },
                { amount: 250, dueDate: new Date(NOW - 10 * DAY), sequence: 1 },
                { amount: 250, dueDate: new Date(NOW + 4 * DAY), sequence: 2 },
            ],
        },
        () => {
            next += 1;
            return `id-${next}`;
        },
        NOW
    );
}

describe("purchaseInInstallments", () => {
    it("charges the whole price to the card and links the plan to that charge", () => {
        const all = rows();
        const charge = all.find((row) => row.table === "transactions");
        const plan = all.find((row) => row.table === "installmentPlans");
        expect(charge?.fields).toMatchObject({ accountId: "card", amount: 600, amountUsd: 600, income: false });
        expect(plan?.fields).toMatchObject({ accountId: "card", transactionId: charge?.localId });
    });

    it("links a payment the ledger has and writes only the rest as paid outside it", () => {
        const all = rows({
            linked: [{ amount: 250, transferId: "transfer" }],
            outside: [{ amount: 100, date: NOW - 30 * DAY }],
        });
        const of = (table: string) => all.filter((row) => row.table === table).map((row) => row.fields);
        expect(of("installmentAllocations")).toStrictEqual([
            { amount: 250, dateCreated: NOW, planId: "id-1", transferId: "transfer" },
        ]);
        expect(of("outsidePayments")).toStrictEqual([
            { amount: 100, amountUsd: 100, date: NOW - 30 * DAY, planId: "id-1" },
        ]);
        expect(of("transfers")).toStrictEqual([]);
    });

    it("files the charge on the ledger's day and month, not the browser's", () => {
        const charge = rows(NOTHING_PAID, fixedOffset(14 * HOUR)).find((row) => row.table === "transactions");
        expect(charge?.fields).toMatchObject({
            day: Date.parse("2026-10-09T10:00:00Z"),
            month: Date.parse("2026-09-30T10:00:00Z"),
        });
    });
});
