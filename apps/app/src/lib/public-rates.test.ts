import { ANCHOR_PAIR_CATALOG, PAIRS_PER_PAGE } from "@outlayr/backend/confect/exchangeRates";
import { P2P_RATE_TYPES } from "@outlayr/money/rates";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "./ledger-books";
import { keepRateRow, quotedCurrencies, rateCursors } from "./public-rates";
import { accountRow, docOf } from "./test-ledger";

type RateBooks = Pick<LedgerBooks, "accounts" | "appMeta" | "budgetPlans" | "budgets" | "mainBudget">;

const booksWith = (
    currency: string,
    accounts: readonly string[],
    favourites?: string,
    budgetPlans: RateBooks["budgetPlans"] = []
): RateBooks => ({
    accounts: accounts.map((code, index) =>
        accountRow({
            currency: code,
            initialBalanceUsd: 0,
            localId: `a${index}`,
            name: code,
            seq: index + 1,
            sortOrder: index,
        })
    ),
    appMeta: [
        { key: "currency", value: currency },
        ...(favourites === undefined ? [] : [{ key: "favouriteCurrencies", value: favourites }]),
    ],
    budgetPlans,
    budgets: [],
    mainBudget: [],
});

describe("quoted currencies", () => {
    it("names each non-USD account currency once", () => {
        expect(quotedCurrencies(booksWith("USD", ["USD", "EUR", "EUR"]))).toStrictEqual(["EUR"]);
    });

    it("leaves out USD but keeps the display currency", () => {
        expect(quotedCurrencies(booksWith("EUR", ["USD", "VES"]))).toStrictEqual(["EUR", "VES"]);
    });

    it("includes favourites and the profile's own display currency", () => {
        expect(quotedCurrencies(booksWith("JPY", ["USD"], "GBP,JPY"))).toStrictEqual(["JPY", "GBP"]);
    });

    // A plan keeps no USD value, so without its rate a Bs 1,000 plan has no amount in the new main currency.
    it("quotes the currency a plan was set in before the main currency changed", () => {
        const plan = docOf<"budgetPlans">({
            amount: 1000,
            categoryId: "food",
            currency: "VES",
            deletedAt: null,
            deviceId: "device",
            localId: "p1",
            month: Date.UTC(2026, 11, 1),
            restoredAt: null,
            seq: 1,
            updatedAt: 0,
            userId: "owner",
        });
        expect(quotedCurrencies(booksWith("USD", ["USD"], undefined, [plan]))).toStrictEqual(["VES"]);
    });
});

describe("rate rows and pages", () => {
    it("keeps VES P2P rows only while VES is quoted", () => {
        const p2p = { quote: "VES", rateType: P2P_RATE_TYPES.USDT };
        expect(keepRateRow(p2p, new Set(["VES", "EUR"]))).toBe(true);
        expect(keepRateRow(p2p, new Set(["EUR"]))).toBe(false);
        expect(keepRateRow({ quote: "EUR", rateType: "official" }, new Set(["EUR"]))).toBe(true);
        expect(keepRateRow({ quote: "EUR", rateType: "eur_reference" }, new Set(["EUR"]))).toBe(false);
    });

    it("asks for the VES P2P page when VES is quoted", () => {
        const index = ANCHOR_PAIR_CATALOG.findIndex(
            (pair) => pair.quote === "VES" && pair.rateType === P2P_RATE_TYPES.USDT
        );
        expect(rateCursors(["VES"])).toContain(Math.floor(index / PAIRS_PER_PAGE) * PAIRS_PER_PAGE);
    });
});
