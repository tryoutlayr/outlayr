import { describe, expect, it } from "vite-plus/test";

import type { VoiceDraft, VoiceQuote } from "@/lib/cloud-ai";

import type { ResolvedVoiceDraft, ResolvedVoiceEntry, ResolvedVoiceTransfer } from "./voice-entry";
import {
    applyVoiceCorrections,
    carrySuggestedFields,
    carryVoiceCorrections,
    suggestedVoiceFields,
} from "./voice-review";

const ENTRY: VoiceDraft = {
    accountName: "Banesco",
    amount: 15,
    categoryName: "Comida",
    currency: null,
    date: "2026-12-21",
    details: null,
    domain: null,
    income: false,
    kind: "entry",
    merchant: "Farmatodo",
    recurrence: null,
};

const QUOTES: readonly VoiceQuote[] = [
    { field: "amount", text: "15" },
    { field: "category", text: "comida" },
    { field: "merchant", text: "Farmatodo" },
];

const RESOLVED_ENTRY: ResolvedVoiceEntry = {
    accountId: "banesco",
    accountUnresolved: false,
    amount: 15,
    categoryId: "comida",
    categoryUnresolved: false,
    currency: "USD",
    date: new Date("2026-12-21T12:00:00.000Z"),
    details: null,
    domain: null,
    income: false,
    kind: "entry",
    merchant: "Farmatodo",
    pendingCategory: null,
    recurrence: null,
    spokenAccount: null,
};

const RESOLVED_TRANSFER: ResolvedVoiceTransfer = {
    amount: 50,
    currency: "USD",
    date: new Date("2026-12-21T12:00:00.000Z"),
    details: null,
    fromAccount: { currency: "USD", id: "banesco", name: "Banesco" },
    fromUnresolved: false,
    kind: "transfer",
    toAccount: { currency: "USD", id: "zinli", name: "Zinli" },
    toUnresolved: false,
};

describe("suggestedVoiceFields", () => {
    it("marks the category and date when the sentence did not quote them", () => {
        const suggested = suggestedVoiceFields(ENTRY, QUOTES);
        expect(suggested).toMatchObject({ account: true, category: false, date: true });
    });

    it("marks a quoted category and date as spoken", () => {
        const quoted: readonly VoiceQuote[] = [
            ...QUOTES,
            { field: "date", text: "hoy" },
            { field: "account", text: "Banesco" },
        ];
        expect(suggestedVoiceFields(ENTRY, quoted)).toMatchObject({
            account: false,
            category: false,
            date: false,
        });
    });

    it("with no quotes marks only the account, and only when no account was named", () => {
        expect(suggestedVoiceFields(ENTRY, null)).toMatchObject({
            account: false,
            category: false,
            date: false,
        });
        expect(suggestedVoiceFields({ ...ENTRY, accountName: null }, null)).toMatchObject({
            account: true,
            category: false,
            date: false,
        });
    });

    it("marks a missing account name even when the model filled other fields", () => {
        expect(suggestedVoiceFields({ ...ENTRY, accountName: null }, QUOTES)).toMatchObject({
            account: true,
            category: false,
            date: true,
        });
    });
});

describe("carrySuggestedFields", () => {
    it("keeps a spoken category as spoken when the next sentence only fixes the amount", () => {
        const before = { draft: ENTRY, suggested: suggestedVoiceFields(ENTRY, QUOTES) };
        const amountOnly: readonly VoiceQuote[] = [{ field: "amount", text: "18" }];
        const fixed: VoiceDraft = { ...ENTRY, amount: 18 };
        expect(carrySuggestedFields(before, fixed, suggestedVoiceFields(fixed, amountOnly))).toMatchObject({
            category: false,
            date: true,
        });
        const moved: VoiceDraft = { ...fixed, categoryName: "Cine" };
        expect(carrySuggestedFields(before, moved, suggestedVoiceFields(moved, amountOnly)).category).toBe(true);
    });
});

describe("applyVoiceCorrections", () => {
    it("overlays an entry category, account, date, amount and details without changing the source draft", () => {
        const corrected = applyVoiceCorrections(RESOLVED_ENTRY, {
            entry: {
                accountId: "zinli",
                amount: 20,
                category: { categoryId: null, pendingCategory: null },
                date: new Date("2026-12-20T12:00:00.000Z"),
                details: "Dinner",
            },
        });
        expect(corrected).toMatchObject({
            accountId: "zinli",
            accountUnresolved: false,
            amount: 20,
            categoryId: null,
            categoryUnresolved: false,
            date: new Date("2026-12-20T12:00:00.000Z"),
            details: "Dinner",
        });
        expect(RESOLVED_ENTRY).toMatchObject({ accountId: "banesco", amount: 15, details: null });
    });

    it("overlays a transfer's legs, keeping both account currencies", () => {
        const corrected = applyVoiceCorrections(RESOLVED_TRANSFER, {
            transfer: { fromAccount: { currency: "USD", id: "cash", name: "Cash" } },
        });
        expect(corrected).toMatchObject({
            fromAccount: { id: "cash" },
            fromUnresolved: false,
            toAccount: { id: "zinli" },
        });
    });
});

describe("carryVoiceCorrections", () => {
    const byHand = {
        amount: 20,
        category: { categoryId: "other", pendingCategory: null },
        merchant: "Mercado",
    };

    it("drops a hand-made fix the sentence spoke about, even when it repeats the value read before", () => {
        const carried = carryVoiceCorrections(
            RESOLVED_ENTRY,
            { entry: byHand },
            { changed: ["amount"], previous: RESOLVED_ENTRY }
        );
        expect(applyVoiceCorrections(RESOLVED_ENTRY, carried)).toMatchObject({
            amount: RESOLVED_ENTRY.amount,
            categoryId: "other",
            merchant: "Mercado",
        });
    });

    it("rounds a kept amount to the units of the currency the sentence moved it to", () => {
        const next: ResolvedVoiceEntry = { ...RESOLVED_ENTRY, currency: "JPY" };
        const carry = (amount: number) =>
            applyVoiceCorrections(
                next,
                carryVoiceCorrections(next, { entry: { amount } }, { changed: ["currency"], previous: RESOLVED_ENTRY })
            ).amount;
        expect(carry(12.6)).toBe(13);
        expect(carry(0.2)).toBe(next.amount);
    });

    it("drops an expense category when the entry turns into income", () => {
        const next: ResolvedVoiceEntry = { ...RESOLVED_ENTRY, categoryId: null, income: true };
        const carried = carryVoiceCorrections(next, { entry: byHand }, { changed: ["kind"], previous: RESOLVED_ENTRY });
        expect(applyVoiceCorrections(next, carried)).toMatchObject({ amount: 20, categoryId: null });
    });

    it("keeps the transfer leg the sentence did not touch", () => {
        const next: ResolvedVoiceDraft = {
            ...RESOLVED_TRANSFER,
            toAccount: { currency: "USD", id: "savings", name: "Savings" },
        };
        const carried = carryVoiceCorrections(
            next,
            {
                transfer: {
                    fromAccount: { currency: "USD", id: "amex", name: "Amex" },
                    toAccount: { currency: "USD", id: "cash", name: "Cash" },
                },
            },
            { changed: ["toAccountName"], previous: RESOLVED_TRANSFER }
        );
        expect(applyVoiceCorrections(next, carried)).toMatchObject({
            fromAccount: { id: "amex" },
            toAccount: { id: "savings" },
        });
    });

    it("drops every fix when the next answer is a different kind of draft", () => {
        expect(
            carryVoiceCorrections(RESOLVED_TRANSFER, { entry: byHand }, { changed: ["kind"], previous: RESOLVED_ENTRY })
        ).toStrictEqual({});
    });
});
