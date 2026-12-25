/// <reference types="vite/client" />
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vite-plus/test";

import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, modules, seedProUser } from "./test.helpers";

function setup() {
    const t = convexTest(schema, modules);
    revenuecatTest.register(t);
    return t;
}

describe("exchange rates query", () => {
    it("refuses an anonymous caller", async () => {
        const t = setup();

        await expect(t.query(api.ledger.exchangeRates, {})).rejects.toThrow(/sign in/);
    });

    it("hands over the rates of favourite currencies the user holds no account in", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await t.run(async (ctx) => {
            await ctx.db.insert("appMeta", {
                deviceId: "device",
                key: "favouriteCurrencies",
                seq: 1,
                updatedAt: 0,
                userId: owner.userId,
                value: "EUR,JPY",
            });
            for (const quote of ["EUR", "JPY", "GBP"]) {
                await ctx.db.insert("exchangeRates", {
                    date: "2026-11-01",
                    fetchedAt: 0,
                    quote,
                    rate: 2,
                    rateType: "official",
                    source: "openexchangerates",
                });
            }
        });

        const rows = await authenticatedAs(t, owner).query(api.ledger.exchangeRates, {});

        expect(rows.map((row) => row.quote).toSorted()).toStrictEqual(["EUR", "JPY"]);
    });

    it("brings every VES P2P row along with VES and never an official pegged rate", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await t.run(async (ctx) => {
            await ctx.db.insert("appMeta", {
                deviceId: "device",
                key: "currency",
                seq: 1,
                updatedAt: 0,
                userId: owner.userId,
                value: "USDT",
            });
            await ctx.db.insert("appMeta", {
                deviceId: "device",
                key: "favouriteCurrencies",
                seq: 2,
                updatedAt: 0,
                userId: owner.userId,
                value: "VES,EUR",
            });
            for (const [quote, rateType, rate] of [
                ["USDT", "official", 1],
                ["VES", "official", 900],
                ["VES", "binance", 1000],
                ["VES", "binance_usdc", 1001],
                ["EUR", "official", 2],
            ] as const) {
                await ctx.db.insert("exchangeRates", {
                    date: "2026-11-01",
                    fetchedAt: 0,
                    quote,
                    rate,
                    rateType,
                    source: "openexchangerates",
                });
            }
        });

        const rows = await authenticatedAs(t, owner).query(api.ledger.exchangeRates, {});

        expect(rows.map((row) => `${row.quote}:${row.rateType}`).toSorted()).toStrictEqual([
            "EUR:official",
            "VES:binance",
            "VES:binance_usdc",
            "VES:official",
        ]);
    });
});
