import { describe, expect, it } from "vite-plus/test";

import { limitOfferOf } from "./paywall-limit";

const plain = (name: string) => ({ currency: "USD", kind: "asset", name });
const person = (name: string) => ({ currency: "USD", kind: "person", name });

const offerOf = (accounts: readonly ReturnType<typeof plain>[], locked = true) =>
    limitOfferOf({
        accounts,
        capturesUsed: 0,
        locked,
        reset: null,
        trigger: "accounts",
    });

describe("limitOfferOf", () => {
    it("lists four accounts of seven, counts the rest, and says another", () => {
        const offer = offerOf(Array.from({ length: 7 }, (_, index) => plain(`Account ${index}`)));

        expect(offer).toMatchObject({ heading: "another", kind: "accounts", more: 3, over: true });
        expect(offer?.kind === "accounts" ? offer.rows.length : 0).toBe(4);
    });

    it("asks for the fifth account only when four plain accounts are the whole ledger", () => {
        const offer = offerOf(Array.from({ length: 4 }, (_, index) => plain(`Account ${index}`)));

        expect(offer).toMatchObject({ heading: "fifth", kind: "accounts" });
    });

    it("asks for another account when a person already holds one of the four slots", () => {
        const offer = offerOf([plain("Bank"), plain("Cash"), plain("Card"), person("Ana")]);

        expect(offer).toMatchObject({ heading: "another", kind: "accounts" });
    });

    it("stays off under the limit", () => {
        expect(offerOf([plain("Bank"), plain("Cash"), plain("Card")])).toBeNull();
    });

    it("stays off when Pro is not locked", () => {
        const accounts = Array.from({ length: 4 }, (_, index) => plain(`Account ${index}`));

        expect(offerOf(accounts, false)).toBeNull();
    });
});
