import { describe, expect, it } from "vite-plus/test";

import { missingAmount, replyOf } from "./email-questions";
import type { MoveQuestion } from "./email-questions";

const CURRENCIES: Record<string, string> = { app: "USDC", bank: "VES", dollars: "USD" };
const currencyOf = (id: string | null) => (id === null ? null : (CURRENCIES[id] ?? null));
const question = (from: Partial<MoveQuestion["from"]>, to: Partial<MoveQuestion["to"]>, entryId: string | null) =>
    ({
        arrived: false,
        bank: "Bank",
        date: 0,
        entryId,
        from: { accountId: null, amount: null, currency: null, ...from },
        id: "q",
        incoming: false,
        to: { accountId: null, amount: null, currency: null, ...to },
    }) as MoveQuestion;

describe("the amount a move still needs", () => {
    const landed = question({ accountId: "app" }, { amount: 950, currency: "VES" }, null);

    it("asks what left, in the currency of the account it left, even for a payment", () => {
        const choice = { accountId: "bank", kind: "account" } as const;
        expect(missingAmount(landed, choice, currencyOf, "app")).toEqual({ accountId: "app", currency: "USDC" });
        expect(missingAmount(landed, { kind: "payment" }, currencyOf, "app")?.currency).toBe("USDC");
    });

    it("asks what arrived only when the other account holds another currency", () => {
        const sent = question({ accountId: "bank", amount: 950, currency: "VES" }, {}, "e1");
        const to = (accountId: string) => missingAmount(sent, { accountId, kind: "account" }, currencyOf, "bank");
        expect(to("dollars")).toEqual({ accountId: "dollars", currency: "USD" });
        expect(missingAmount(sent, { kind: "payment" }, currencyOf, "bank")).toBeNull();
        const income = {
            ...question({}, { accountId: "bank", amount: 950, currency: "VES" }, "e1"),
            incoming: true,
        };
        expect(missingAmount(income, { accountId: "app", kind: "account" }, currencyOf, "bank")?.currency).toBe("USDC");
    });
});

describe("the answer sent", () => {
    const choice = { accountId: "bank", kind: "account" } as const;

    it("waits while the figure on screen is not the one last read", () => {
        const landed = question({ accountId: "app" }, { amount: 950, currency: "VES" }, null);
        const asked = {
            amount: 1,
            choice,
            missing: { accountId: "app", currency: "USDC" },
            ownId: "app",
            question: landed,
        };
        expect(replyOf({ ...asked, unfinished: true })).toBeNull();
        expect(replyOf({ ...asked, unfinished: false })).toMatchObject({ amount: 1, fromAccountId: "app" });
        expect(replyOf({ ...asked, amount: null, unfinished: false })).toBeNull();
    });

    it("runs into the account that was paid, before its entry has synced", () => {
        const income = question({}, { accountId: "app", amount: 25, currency: "USDC" }, "not-synced");
        const asked = { amount: null, choice, missing: null, ownId: "app", unfinished: false };
        expect(replyOf({ ...asked, question: { ...income, incoming: true } })).toMatchObject({
            fromAccountId: "bank",
            toAccountId: "app",
        });
        expect(replyOf({ ...asked, question: income })).toMatchObject({ fromAccountId: "app", toAccountId: "bank" });
    });
});
