/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { fails, fakeModel, searched } from "@outlayr/ai/testing";
import type { FakeResponseStep } from "@outlayr/ai/testing";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import schema from "../convex/schema";
import { rateLimiter } from "./enrichment";
import { runGroundedLookup, runGroundedLookupCall, searchCountry } from "./groundedLookup";
import type { GroundedLookupCtx, GroundedRunArgs } from "./groundedLookup";
import { runEdge } from "./lib/runEdge";
import { logoResponse, modules } from "./test.helpers";

beforeEach(() => {
    vi.stubGlobal("fetch", () => Promise.resolve(logoResponse()));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const searchModel = (...responses: FakeResponseStep[]) =>
    fakeModel(responses, { feature: "grounded_lookup", webSearch: true });

const callLookup = (fake: ReturnType<typeof searchModel>, args: GroundedRunArgs) =>
    runEdge(runGroundedLookupCall(fake.model, args));

const callRun = (ctx: GroundedLookupCtx, args: GroundedRunArgs, fake: ReturnType<typeof searchModel>) =>
    runEdge(runGroundedLookup(ctx, args, fake.model));

const BASE_ARGS = { income: false, key: "farmatodo", name: "Farmatodo" };

const CONFIDENT_PAYLOAD = {
    categoryName: "Healthcare",
    domain: "farmatodo.com",
    domainConfidence: "high",
    emoji: "💊",
    merchantName: "Farmatodo",
    privateWords: false,
    tags: ["pharmacy"],
};

describe("runGroundedLookupCall (single-call collapse, measured 2026-08-03)", () => {
    it("parses JSON wrapped in a ```json fence", async () => {
        const text = [
            "Here is what I found after searching:",
            "```json",
            JSON.stringify(CONFIDENT_PAYLOAD),
            "```",
        ].join("\n");
        const grounding = searchModel(searched(text, ["https://farmatodo.com/about"]));

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.candidate).toMatchObject({
            categoryName: "Healthcare",
            domain: "farmatodo.com",
        });
    });

    it("parses JSON wrapped in surrounding prose with no fence at all", async () => {
        const text = `Based on my search, this is a pharmacy chain. ${JSON.stringify(CONFIDENT_PAYLOAD)} I am confident in this answer.`;
        const grounding = searchModel(searched(text, ["https://farmatodo.com/about"]));

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.candidate).toMatchObject({
            categoryName: "Healthcare",
            domain: "farmatodo.com",
        });
    });

    it("degrades to an all-null candidate on unparseable output, without throwing", async () => {
        const grounding = searchModel({ text: "I was unable to confirm any details about this merchant." });

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.candidate).toMatchObject({
            categoryName: null,
            domain: null,
            emoji: null,
            tags: [],
        });
    });

    it("tells a search that found nothing from one that failed", async () => {
        const nothing = JSON.stringify({ categoryName: null, domain: null, merchantName: null, tags: [] });
        const answered = async (step: FakeResponseStep) =>
            (await callLookup(searchModel(step), { ...BASE_ARGS, accountScope: "acve" })).answered;

        await expect(answered(searched(nothing, ["https://unrelated.example/"]))).resolves.toBeTruthy();
        await expect(answered(searched("I could not tell.", ["https://unrelated.example/"]))).resolves.toBeFalsy();
        await expect(answered({ text: nothing })).resolves.toBeFalsy();
    });

    it("does not retry a failed provider call", async () => {
        const throwing = fakeModel([fails("network down")], {
            feature: "grounded_lookup",
            repeat: true,
            webSearch: true,
        });

        await expect(callLookup(throwing, BASE_ARGS)).rejects.toThrow();

        expect(throwing.requests).toHaveLength(1);
    });

    it("a confident, corroborated result reports usage, searches and sources", async () => {
        const grounding = searchModel(searched(JSON.stringify(CONFIDENT_PAYLOAD), ["https://farmatodo.com/about"]));

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.candidate).toMatchObject({
            categoryName: "Healthcare",
            domain: "farmatodo.com",
            key: "farmatodo",
            tags: ["pharmacy"],
        });
        expect(outcome.sources).toStrictEqual([{ url: "https://farmatodo.com/about" }]);
        expect(outcome.searchCalls).toBe(1);
        expect(outcome.inputTokens).toBeGreaterThan(0);
        expect(outcome.outputTokens).toBeGreaterThan(0);
    });

    it.each([{ domainConfidence: undefined }, { merchantName: " " }])(
        "keeps incomplete verification %j out of both logo paths",
        async (missing) => {
            const text = JSON.stringify({ ...CONFIDENT_PAYLOAD, ...missing });
            const outcome = await callLookup(searchModel(searched(text, ["https://www.farmatodo.com/"])), BASE_ARGS);

            expect(outcome.answer).toMatchObject({ categoryName: "Healthcare", domain: null });
            expect(outcome.candidate.domain).toBeNull();
        }
    );

    it("uses a store chain's site to search for a branch but requires independent evidence", async () => {
        const text = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: "becoenlinea.com", merchantName: "BECO" });
        const grounding = searchModel(searched(text, ["https://directory.example/tiendas/becoenlinea.com"]));
        const outcome = await callLookup(grounding, {
            currency: "VES",
            income: false,
            key: "tiendas beco chacao|ves",
            name: "TIENDAS BECO CHACAO",
        });
        const [request] = grounding.requests;
        expect(JSON.parse(String(request?.messages[0]?.content))).toMatchObject({
            catalogSite: { domain: "becoenlinea.com" },
        });
        expect(outcome.answer.domain).toBeNull();
        expect(outcome.candidate.domain).toBeNull();
    });

    it.each([
        ["Excelsior Gama", "https://empresa.gamaenlinea.com/nosotros/", "gamaenlinea.com"],
        ["Excelsior Gama", "https://directory.example/gamaenlinea.com", null],
        ["Another seller", "https://empresa.gamaenlinea.com/nosotros/", null],
    ])(
        "recovers a missing corporate logo only for the matching seller %s and source %s",
        async (merchantName, url, expected) => {
            const text = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: "excelsiorgama.com", merchantName });
            const grounding = searchModel(searched(text, ["https://excelsiorgama.com/", url]));
            const outcome = await runEdge(
                runGroundedLookupCall(
                    grounding.model,
                    {
                        currency: "VES",
                        income: false,
                        key: "excelsior gama|ves",
                        name: "Excelsior Gama",
                    },
                    (site) => Effect.succeed(site === "gamaenlinea.com" ? "found" : "none")
                )
            );
            expect(outcome.answer.domain).toBe(expected);
            expect(outcome.candidate.domain).toBe(expected);
        }
    );

    it.each([
        ["TOKS POLANCO", "MXN", "toks.com.mx"],
        ["TOKS MARKET", "USD", undefined],
        ["Restaurante El Portón Puebla", "MXN", "porton.com.mx"],
        ["Restaurante El Portón Caracas", "VES", undefined],
        ["Reembolso para Ana de Tiendas BECO", "VES", undefined],
        ["TIENDAS BECONSA", "VES", undefined],
    ])("limits market and branch hints for %s", async (name, currency, domain) => {
        const grounding = searchModel(searched(JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: null }), []));
        await callLookup(grounding, { currency, income: false, key: "merchant", name });
        const [request] = grounding.requests;
        expect(JSON.parse(String(request?.messages[0]?.content)).catalogSite?.domain).toBe(domain);
    });

    it("does not replace Farmadon with a similarly named pharmacy found by search", async () => {
        const grounding = searchModel(searched(JSON.stringify(CONFIDENT_PAYLOAD), ["https://farmatodo.com/tiendas"]));
        const outcome = await callLookup(grounding, {
            income: false,
            key: "farmadon maracaibo|ves",
            name: "FARMADON MARACAIBO",
        });

        expect(outcome.answer).toMatchObject({ categoryName: "Healthcare", domain: null, merchantName: null });
        expect(outcome.candidate).toMatchObject({ domain: null, merchantName: null });
    });

    it.each([
        ["OPENAI 04123", "ChatGPT", "chatgpt.com"],
        ["AMZN Mktp US*2K4LM9", "Amazon", "amazon.com"],
    ])("keeps a verified trading name for the billing alias %s", async (name, merchantName, domain) => {
        const text = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain, merchantName });
        const grounding = searchModel(searched(text, [`https://${domain}/pricing/`]));
        const outcome = await callLookup(grounding, { income: false, key: "merchant|usd", name });

        expect(outcome.answer).toMatchObject({ domain, merchantName });
    });

    it("verifies an absolute DNS name from search against the same bare logo key", async () => {
        const text = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: "www.farmatodo.com." });
        const grounding = searchModel(searched(text, ["https://www.farmatodo.com./tiendas"]));
        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.answer.domain).toBe("farmatodo.com");
        expect(outcome.candidate.domain).toBe("farmatodo.com");
    });

    it("drops Gemini's grounding redirects, so they cannot corroborate google.com", async () => {
        const redirect = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC123";
        const grounding = searchModel(searched(JSON.stringify(CONFIDENT_PAYLOAD), [redirect]));

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.sources).toStrictEqual([]);
    });

    it("returns the storefront when only its corroborated logo is usable", async () => {
        const grounding = searchModel(
            searched(JSON.stringify({ ...CONFIDENT_PAYLOAD, alternateDomain: "www.farmatodo.com.ve" }), [
                "https://farmatodo.com/",
                "https://store.farmatodo.com.ve/offers",
            ])
        );
        vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
            const url = input instanceof Request ? input.url : String(input);
            return Promise.resolve(
                url === "https://logos.tryoutlayr.com/merchants/farmatodo.com.ve"
                    ? logoResponse()
                    : new Response(null, { status: 404 })
            );
        });

        const outcome = await callLookup(grounding, BASE_ARGS);
        expect(outcome.answer.domain).toBe("farmatodo.com.ve");
        expect(outcome.candidate.domain).toBe("farmatodo.com.ve");
    });

    it.each([
        ["delivery.rincon.com.mx", "rincon.com.mx"],
        ["pedidos.el-rincon.com", "el-rincon.com"],
        ["delivery.pedidos.example", null],
        ["rincon.marketplace.example", null],
    ])("recovers only a matching merchant's own logo from %s", async (domain, expected) => {
        const text = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain, merchantName: "El Rincón" });
        const grounding = searchModel(searched(text, [`https://${domain}/menu`]));
        const outcome = await runEdge(
            runGroundedLookupCall(grounding.model, { income: false, key: "el rincon", name: "El Rincón" }, (site) =>
                Effect.succeed(site === domain ? "none" : "found")
            )
        );
        expect(outcome.answer.domain).toBe(expected);
        expect(outcome.candidate.domain).toBe(expected);
    });

    it("gives the person a merchant's site whose logo check failed, and keeps it off the shared list", async () => {
        const grounding = searchModel(searched(JSON.stringify(CONFIDENT_PAYLOAD), ["https://farmatodo.com/"]));
        const outcome = await runEdge(
            runGroundedLookupCall(grounding.model, BASE_ARGS, () => Effect.succeed("unknown"))
        );
        expect(outcome.answer.domain).toBe("farmatodo.com");
        expect(outcome.candidate.domain).toBeNull();
    });

    it("does not probe an unsupported alternate when the main site has no logo", async () => {
        const grounding = searchModel(
            searched(JSON.stringify({ ...CONFIDENT_PAYLOAD, alternateDomain: "unrelated.example" }), [
                "https://farmatodo.com/",
                "https://directory.example/unrelated.example",
            ])
        );
        const probes: string[] = [];
        const outcome = await runEdge(
            runGroundedLookupCall(grounding.model, BASE_ARGS, (domain) => {
                probes.push(domain);
                return Effect.succeed(domain === "unrelated.example" ? "found" : "none");
            })
        );
        expect(probes).toStrictEqual(["farmatodo.com"]);
        expect(outcome.answer).toMatchObject({ domain: null, merchantName: "Farmatodo", categoryName: "Healthcare" });
        expect(outcome.candidate.domain).toBeNull();
    });
});

describe("a business named without a search", () => {
    const named = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: null, domainConfidence: "low", privateWords: true });

    it("searches once more for the business alone, never the rest of the note", async () => {
        const site = searched(JSON.stringify({ ...CONFIDENT_PAYLOAD, categoryName: null }), ["https://farmatodo.com/"]);
        const grounding = searchModel({ text: named }, site);

        const outcome = await callLookup(grounding, { ...BASE_ARGS, name: "Farmatodo, pastillas de Andrea" });

        expect(outcome.answer).toMatchObject({ categoryName: "Healthcare", domain: "farmatodo.com" });
        expect(JSON.stringify(grounding.requests[1]?.messages)).not.toContain("Andrea");
        expect(outcome.candidate.key).toBe("farmatodo");
    });

    it("drops a site the second look found for another business", async () => {
        const other = JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: "lunacafe.com", merchantName: "Luna Café" });
        const grounding = searchModel({ text: named }, searched(other, ["https://lunacafe.com/"]));

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.answer).toMatchObject({ domain: null, merchantName: "Farmatodo" });
        expect(outcome.candidate.domain).toBeNull();
    });

    it("does not look again for a person or a plain purchase", async () => {
        const grounding = searchModel({
            text: JSON.stringify({ ...CONFIDENT_PAYLOAD, domain: null, merchantName: null }),
        });

        await callLookup(grounding, { ...BASE_ARGS, name: "Andrea" });

        expect(grounding.requests).toHaveLength(1);
    });
});

describe("searchCountry", () => {
    it.each([
        ["MXN", "VE", "MX"],
        ["VES", undefined, "VE"],
        ["USD", "VE", "VE"],
        ["EUR", "ES", "ES"],
        ["USDT", undefined, undefined],
        ["XOF", "SN", "SN"],
    ])("searches a %s charge on a phone from %s in %s", (currency, regionCode, country) => {
        expect(searchCountry({ currency, regionCode })).toBe(country);
    });
});

describe("runGroundedLookup guards (ADR-11 order)", () => {
    it.each([true, undefined])(
        "shares a note under the business alone when privateWords is %s",
        async (privateWords) => {
            const t = convexTest(schema, modules);
            rateLimiterTest.register(t);
            revenuecatTest.register(t);
            const name = "Farmatodo pastillas de Andrea";
            const answer = JSON.stringify({ ...CONFIDENT_PAYLOAD, privateWords });
            const grounding = searchModel(searched(answer, ["https://farmatodo.com/about"]));

            await t.action(async (ctx) =>
                callRun(ctx, { ...BASE_ARGS, key: "farmatodo pastillas de andrea", name }, grounding)
            );

            const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
            expect(rows.map(({ key }) => key)).toStrictEqual(["farmatodo"]);
        }
    );

    it("performs no model work when groundedPerKey is already exhausted for this key", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        await t.run((ctx) => rateLimiter.limit(ctx, "groundedPerKey", { key: "farmatodo" }));
        const grounding = searchModel({ text: "irrelevant" });

        await t.action(async (ctx) => callRun(ctx, BASE_ARGS, grounding));

        expect(grounding.requests).toHaveLength(0);
    });

    it("performs no model work when groundedBudgetMicros is exhausted (T7)", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const limitSpy = vi
            .spyOn(rateLimiter, "limit")
            .mockImplementation(async (_ctx, name) =>
                name === "groundedBudgetMicros" ? { ok: false, retryAfter: 1000 } : { ok: true, retryAfter: undefined }
            );
        const grounding = searchModel({ text: "irrelevant" });

        await t.action(async (ctx) => callRun(ctx, BASE_ARGS, grounding));

        expect(grounding.requests).toHaveLength(0);
        limitSpy.mockRestore();
    });

    it("a confident result writes merchantKnowledge and records spend as published", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const grounding = searchModel(searched(JSON.stringify(CONFIDENT_PAYLOAD), ["https://farmatodo.com/about"]));

        await t.action(async (ctx) => callRun(ctx, BASE_ARGS, grounding));

        const knowledge = await t.run((ctx) =>
            ctx.db
                .query("merchantKnowledge")
                .withIndex("by_key", (q) => q.eq("key", "farmatodo"))
                .unique()
        );
        expect(knowledge).toMatchObject({
            categoryName: "Healthcare",
            domain: "farmatodo.com",
        });
        expect(knowledge).not.toHaveProperty("logoKey");

        const spend = await t.run((ctx) => ctx.db.query("groundedSpend").collect());
        expect(spend).toHaveLength(1);
        expect(spend[0]).toMatchObject({ published: true });
    });

    it.each([
        [503, "takenos.com"],
        [404, null],
    ])("finds an account's website when the check of its logo answers %i", async (status, domain) => {
        vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status })));
        const answer = { ...CONFIDENT_PAYLOAD, domain: "takenos.com", merchantName: "Takenos" };
        const outcome = await callLookup(searchModel(searched(JSON.stringify(answer), ["https://takenos.com/"])), {
            accountScope: "acve",
            income: true,
            key: "takenos|acve",
            name: "Takenos",
        });
        expect(outcome.answer.domain).toBe(domain);
    });

    it("keeps the answer for an account away from payees with the same name", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const answer = { ...CONFIDENT_PAYLOAD, domain: "takenos.com", merchantName: "Takenos" };
        const grounding = searchModel(searched(JSON.stringify(answer), ["https://takenos.com/"]));

        await t.action(async (ctx) =>
            callRun(ctx, { accountScope: "acve", income: true, key: "taquenos|acve", name: "Taquenos" }, grounding)
        );

        const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
        // Nor is what the person called it, which another account would read.
        expect(rows.map(({ domain, key }) => [key, domain])).toStrictEqual([["takenos|acve", "takenos.com"]]);
    });

    it("shares no words of a person's account that the answer only repeats", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const share = async (key: string, merchantName: string, domain: string) => {
            const answer = { ...CONFIDENT_PAYLOAD, domain, merchantName, tags: ["alice"] };
            const grounding = searchModel(searched(JSON.stringify(answer), [`https://www.${domain}/`]));
            await t.action(async (ctx) =>
                callRun(ctx, { accountScope: "acus", income: true, key: `${key}|acus`, name: merchantName }, grounding)
            );
        };
        await share("first", "Chase Alice Personal Savings", "chase.com");
        await share("second", "Northbank Ann", "annual.northbank.com");
        await share("third", "Bank of America", "bankofamerica.com");
        const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
        expect(rows.map(({ domain, merchantName }) => [merchantName, domain])).toStrictEqual([
            ["Bank of America", "bankofamerica.com"],
        ]);
        expect(JSON.stringify(rows)).not.toMatch(/alice/iu);
    });

    it("records spend without publishing a domain when the logo worker is unavailable", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 503 })));
        const grounding = searchModel(searched(JSON.stringify(CONFIDENT_PAYLOAD), ["https://farmatodo.com/"]));
        await t.action(async (ctx) => callRun(ctx, BASE_ARGS, grounding));
        await expect(t.run((ctx) => ctx.db.query("merchantKnowledge").first())).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.query("groundedSpend").first())).resolves.toMatchObject({
            published: false,
            searchCalls: 1,
        });
    });

    it("a thrown model call records spend as unpublished instead of dying uncaught", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const aborting = searchModel(fails("The operation was aborted"));
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

        await expect(t.action(async (ctx) => callRun(ctx, BASE_ARGS, aborting))).resolves.not.toThrow();

        const knowledge = await t.run((ctx) =>
            ctx.db
                .query("merchantKnowledge")
                .withIndex("by_key", (q) => q.eq("key", "farmatodo"))
                .unique()
        );
        expect(knowledge).toBeNull();

        const spend = await t.run((ctx) => ctx.db.query("groundedSpend").collect());
        expect(spend).toHaveLength(1);
        expect(spend[0]).toMatchObject({
            actualMicros: 0,
            published: false,
            searchCalls: 0,
        });
        warnSpy.mockRestore();
    });

    it("an uncorroborated result records spend but writes nothing to merchantKnowledge", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const grounding = searchModel({ text: JSON.stringify(CONFIDENT_PAYLOAD) });

        await t.action(async (ctx) => callRun(ctx, BASE_ARGS, grounding));

        const knowledge = await t.run((ctx) =>
            ctx.db
                .query("merchantKnowledge")
                .withIndex("by_key", (q) => q.eq("key", "farmatodo"))
                .unique()
        );
        expect(knowledge).toBeNull();

        const spend = await t.run((ctx) => ctx.db.query("groundedSpend").collect());
        expect(spend).toHaveLength(1);
        expect(spend[0]).toMatchObject({ published: false });
    });
});

describe("runGroundedLookupCall domain guard (model-hallucinated denylisted domain)", () => {
    it.each([["img.logo.dev", "https://img.logo.dev/about"]])(
        "nulls a corroborated but denylisted domain %s",
        async (domain, sourceUrl) => {
            const grounding = searchModel(searched(JSON.stringify({ ...CONFIDENT_PAYLOAD, domain }), [sourceUrl]));

            const outcome = await callLookup(grounding, BASE_ARGS);

            expect(outcome.candidate.domain).toBeNull();
        }
    );
});

describe("runGroundedLookupCall for a queued row", () => {
    const TREE_ARGS = {
        categoryTree: [{ children: [], name: "Trips" }],
        income: false,
        key: "care4bag ae|eur",
        name: "CARE4BAG AE",
    };

    it("answers in the owner's category and publishes only the canonical one", async () => {
        const grounding = searchModel(
            searched(
                JSON.stringify({
                    canonicalCategory: "Travel",
                    categoryName: "Trips",
                    domain: "care4bag.gr",
                    domainConfidence: "high",
                    emoji: null,
                    merchantName: "Care4Bag",
                    tags: ["luggage"],
                }),
                ["https://www.care4bag.gr/"]
            )
        );

        const outcome = await callLookup(grounding, { ...TREE_ARGS, distinctId: "private-id" });

        expect(outcome.answer).toStrictEqual({
            categoryName: "Trips",
            domain: "care4bag.gr",
            emoji: null,
            merchantName: "Care4Bag",
            parentCategoryName: null,
            tags: ["luggage"],
        });
        expect(outcome.candidate).toMatchObject({ categoryName: "Travel", merchantName: "Care4Bag" });
        const [request] = grounding.requests;
        expect(JSON.stringify(request?.systemPrompts)).not.toMatch(/Trips|CARE4BAG|private-id/);
        expect(request?.messages[0]?.role).toBe("user");
        expect(JSON.parse(String(request?.messages[0]?.content))).toStrictEqual({
            canonicalCategories: expect.arrayContaining(["Travel"]),
            categoryTree: TREE_ARGS.categoryTree,
            income: false,
            name: TREE_ARGS.name,
        });
    });

    it.each([
        ["high", "https://care4bag.gr.example.org/"],
        ["medium", "https://directory.example.org/care4bag.gr"],
        ["low", "https://care4bag.gr/"],
    ])("keeps a %s confidence mismatch or guess out of both logo paths", async (domainConfidence, source) => {
        const result = {
            canonicalCategory: "Travel",
            categoryName: "Trips",
            domain: "care4bag.gr",
            domainConfidence,
            merchantName: "Care4Bag",
            tags: [],
        };
        const grounding = searchModel(searched(JSON.stringify(result), [source]));
        const outcome = await callLookup(grounding, TREE_ARGS);

        expect(outcome.answer).toMatchObject({ categoryName: "Trips", domain: null, merchantName: "Care4Bag" });
        expect(outcome.candidate.domain).toBeNull();
    });

    it("keeps the first category in the owner's language separate from the shared category", async () => {
        const result = {
            canonicalCategory: "Healthcare",
            categoryName: "Salud",
            domain: "WWW.FARMATODO.COM",
            domainConfidence: "medium",
            merchantName: "Farmatodo",
            tags: [],
        };
        const grounding = searchModel(searched(JSON.stringify(result), ["https://tienda.farmatodo.com/"]));
        const outcome = await callLookup(grounding, { ...BASE_ARGS, categoryTree: [], locale: "es-VE" });

        expect(outcome.answer).toMatchObject({ categoryName: "Salud", domain: "farmatodo.com" });
        expect(outcome.candidate.categoryName).toBe("Healthcare");
    });

    it("drops even a high-confidence domain if the provider returns no sources", async () => {
        const grounding = searchModel({
            text: JSON.stringify({
                canonicalCategory: "Travel",
                categoryName: "Trips",
                domain: "care4bag.com",
                domainConfidence: "high",
                merchantName: "Care4Bag",
                tags: [],
            }),
        });

        const outcome = await callLookup(grounding, TREE_ARGS);

        expect(outcome.answer.domain).toBeNull();
    });
});
