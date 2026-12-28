import { describe, expect, it } from "vite-plus/test";

import { answerOf, askedCurrency } from "./bank-email-questions";
import type { BankEmailQuestion } from "./bank-email-questions";

const usdc = { currency: "USDC", id: "acc-belo" };
const ves = { currency: "VES", id: "acc-ves" };
const usd = { currency: "USD", id: "acc-usd" };

// SAFETY: only Convex mints this branded id.
const id = "question" as BankEmailQuestion["id"];

const question = (overrides: Partial<BankEmailQuestion>): BankEmailQuestion => ({
    arrived: false,
    bank: "Example Bank",
    date: 0,
    entryId: "entry",
    from: { accountId: null, amount: 100, currency: "USD" },
    id,
    to: { accountId: null, amount: null, currency: null },
    ...overrides,
});

// The email said only what arrived, so the entry does not exist yet.
const exchange = question({
    entryId: null,
    from: { accountId: "acc-belo", amount: null, currency: null },
    to: { accountId: null, amount: 5000, currency: "VES" },
});

describe("answering a transfer question", () => {
    it("holds an exchange until the user types what left, for a move and for a payment", () => {
        for (const pick of [{ kind: "move", other: ves } as const, { kind: "notMove" } as const]) {
            expect(askedCurrency(exchange, false, { amount: 0, own: usdc, pick })).toBe("USDC");
            expect(answerOf(exchange, false, { amount: 0, own: usdc, pick })).toBeNull();
        }

        const move = answerOf(exchange, false, { amount: 12.5, own: usdc, pick: { kind: "move", other: ves } });
        expect(move).toStrictEqual({ amount: 12.5, fromAccountId: "acc-belo", kind: "move", toAccountId: "acc-ves" });

        const payment = answerOf(exchange, false, { amount: 12.5, own: usdc, pick: { kind: "notMove" } });
        expect(payment).toStrictEqual({ accountId: "acc-belo", amount: 12.5, kind: "notMove" });
    });

    it("sends the accounts the other way round for money that came in", () => {
        const incoming = question({
            from: { accountId: null, amount: null, currency: null },
            to: { accountId: "acc-usd", amount: 100, currency: "USD" },
        });
        const savings = { currency: "USD", id: "acc-savings" };

        const answer = answerOf(incoming, true, { amount: 0, own: usd, pick: { kind: "move", other: savings } });
        expect(answer).toStrictEqual({ fromAccountId: "acc-savings", kind: "move", toAccountId: "acc-usd" });
    });

    it("asks what arrived when the other account holds another currency, even a dollar stablecoin", () => {
        const draft = { amount: 0, own: usd, pick: { kind: "move", other: usdc } } as const;

        expect(askedCurrency(question({}), false, draft)).toBe("USDC");
        expect(answerOf(question({}), false, draft)).toBeNull();
    });
});
