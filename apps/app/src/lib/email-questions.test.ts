import { describe, expect, it } from "vite-plus/test";

import { missingAmount } from "./email-questions";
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
        to: { accountId: null, amount: null, currency: null, ...to },
    }) as MoveQuestion;

describe("the amount a move still needs", () => {
    const landed = question({ accountId: "app" }, { amount: 950, currency: "VES" }, null);

    it("asks what left, in the currency of the account it left, even for a payment", () => {
        const choice = { accountId: "bank", kind: "account" } as const;
        expect(missingAmount(landed, false, choice, currencyOf, "app")).toEqual({ accountId: "app", currency: "USDC" });
        expect(missingAmount(landed, false, { kind: "payment" }, currencyOf, "app")?.currency).toBe("USDC");
    });

    it("asks what arrived only when the other account holds another currency", () => {
        const sent = question({ accountId: "bank", amount: 950, currency: "VES" }, {}, "e1");
        const to = (accountId: string) =>
            missingAmount(sent, false, { accountId, kind: "account" }, currencyOf, "bank");
        expect(to("dollars")).toEqual({ accountId: "dollars", currency: "USD" });
        expect(missingAmount(sent, false, { kind: "payment" }, currencyOf, "bank")).toBeNull();
        const income = question({}, { accountId: "bank", amount: 950, currency: "VES" }, "e1");
        expect(missingAmount(income, true, { accountId: "app", kind: "account" }, currencyOf, "bank")?.currency).toBe(
            "USDC"
        );
    });
});
