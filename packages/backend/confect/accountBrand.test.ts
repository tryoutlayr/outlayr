/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { isNameOfSite } from "./lib/merchantTrust";
import { authenticatedAs, modules, seedAuthUser, seedProUser } from "./test.helpers";

const ASK = {
    aiConsent: AI_CONSENT_VERSION,
    company: "Takenos",
    groundedLookup: true,
    regionCode: "VE",
    shareAnalytics: false,
};

const outside = vi.fn((..._: Parameters<typeof fetch>) => Promise.resolve(new Response("{}", { status: 400 })));

function setUp() {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    return t;
}

beforeEach(() => {
    outside.mockClear();
    vi.stubGlobal("fetch", outside);
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("accountBrand.find", () => {
    it("sends a company's name out only for a Pro person who allowed AI and web lookups", async () => {
        const t = setUp();
        const pro = authenticatedAs(t, await seedProUser(t));
        const free = authenticatedAs(t, await seedAuthUser(t));

        await t.action(api.accountBrand.find, ASK);
        await free.action(api.accountBrand.find, ASK);
        await pro.action(api.accountBrand.find, { ...ASK, groundedLookup: false });
        await pro.action(api.accountBrand.find, { ...ASK, aiConsent: undefined });
        expect(outside).not.toHaveBeenCalled();

        await expect(pro.action(api.accountBrand.find, ASK)).resolves.toStrictEqual({ answered: false, brand: null });
        const asked = outside.mock.calls.length;
        expect(asked).toBeGreaterThan(0);

        // The search failed, so asking again has to search again.
        await pro.action(api.accountBrand.find, ASK);
        expect(outside.mock.calls.length).toBeGreaterThan(asked);
    });

    it("the search never gets the numbers someone said with a company, nor a whole sentence", async () => {
        const t = setUp();
        const pro = authenticatedAs(t, await seedProUser(t));
        const sent = () => outside.mock.calls.map((call) => JSON.stringify(call)).join("\n");

        await pro.action(api.accountBrand.find, { ...ASK, company: "N26 #4821 DE89 3704-0044 me@mail.com" });
        expect(sent()).toContain("N26");
        expect(sent()).not.toMatch(/4821|DE89|3704|0044|mail/u);

        outside.mockClear();
        const company = "what we put aside for Sofia's college";
        await expect(pro.action(api.accountBrand.find, { ...ASK, company })).resolves.toStrictEqual({
            answered: true,
            brand: null,
        });
        expect(outside).not.toHaveBeenCalled();
    });

    it("answers from the shared list only with a website a search confirmed for an account", async () => {
        const t = setUp();
        const free = authenticatedAs(t, await seedAuthUser(t));
        const record = (key: string, domain: string, source: "model" | "web") =>
            t.mutation(internal.merchantKnowledge.record, {
                categoryName: "Interest",
                domain,
                emoji: null,
                keys: [key],
                merchantName: "Takenos",
                modelId: "test-model",
                parentCategoryName: null,
                resolvedAt: Date.now(),
                source,
                tags: [],
            });

        await record("takenos|ves", "a-shop.example", "web");
        await record("takenos|acve", "a-guess.example", "model");
        await expect(free.action(api.accountBrand.find, ASK)).resolves.toStrictEqual({ answered: false, brand: null });

        await record("takenos|acve", "takenos.com", "web");
        await expect(free.action(api.accountBrand.find, ASK)).resolves.toStrictEqual({
            answered: true,
            brand: { domain: "takenos.com", name: "Takenos" },
        });
        expect(outside).not.toHaveBeenCalled();
    });

    it.each([
        ["Chase", "chase.com", true],
        ["Banco de Venezuela", "www.bancodevenezuela.com", true],
        ["Cash App", "cash.app", true],
        ["Crédit Agricole", "credit-agricole.fr", true],
        ["Northbank Ann", "annual.northbank.com", false],
        ["Chase Ann", "chase.com", false],
        ["App", "cash.app", false],
    ])("%s is the name of %s: %s", (company, domain, expected) => {
        expect(isNameOfSite(company, domain)).toBe(expected);
    });
});
