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

/** The two calls of a merchant's lookup: one names the business, the next searches for it. */
const lookupModel = <Site, Named = Site>(site: Site, found: Parameters<typeof searched>[1], named?: Named) =>
    searchModel({ text: JSON.stringify(named ?? site) }, searched(JSON.stringify(site), found));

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
    tags: ["pharmacy"],
};

describe("runGroundedLookupCall", () => {
    it("parses JSON wrapped in a ```json fence", async () => {
        const text = [
            "Here is what I found after searching:",
            "```json",
            JSON.stringify(CONFIDENT_PAYLOAD),
            "```",
        ].join("\n");
        const grounding = searchModel({ text }, searched(text, ["https://farmatodo.com/about"]));

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.candidate).toMatchObject({
            categoryName: "Healthcare",
            domain: "farmatodo.com",
        });
    });

    it("parses JSON wrapped in surrounding prose with no fence at all", async () => {
        const text = `Based on my search, this is a pharmacy chain. ${JSON.stringify(CONFIDENT_PAYLOAD)} I am confident in this answer.`;
        const grounding = searchModel({ text }, searched(text, ["https://farmatodo.com/about"]));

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
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/about"]);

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
            const outcome = await callLookup(
                searchModel({ text }, searched(text, ["https://www.farmatodo.com/"])),
                BASE_ARGS
            );

            expect(outcome.answer).toMatchObject({ categoryName: "Healthcare", domain: null });
            expect(outcome.candidate.domain).toBeNull();
        }
    );

    it("uses a store chain's site to search for a branch but requires independent evidence", async () => {
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain: "becoenlinea.com", merchantName: "BECO" }, [
            "https://directory.example/tiendas/becoenlinea.com",
        ]);
        const outcome = await callLookup(grounding, {
            currency: "VES",
            income: false,
            key: "tiendas beco chacao|ves",
            name: "TIENDAS BECO CHACAO",
        });
        const [, request] = grounding.requests;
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
            const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain: "excelsiorgama.com", merchantName }, [
                "https://excelsiorgama.com/",
                url,
            ]);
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
        ["TIENDAS BECONSA", "VES", undefined],
    ])("limits market and branch hints for %s", async (name, currency, domain) => {
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain: null, merchantName: name }, []);
        await callLookup(grounding, { currency, income: false, key: "merchant", name });
        const [, request] = grounding.requests;
        expect(JSON.parse(String(request?.messages[0]?.content)).catalogSite?.domain).toBe(domain);
    });

    it("does not replace Farmadon with a similarly named pharmacy found by search", async () => {
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/tiendas"]);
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
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain, merchantName }, [`https://${domain}/pricing/`]);
        const outcome = await callLookup(grounding, { income: false, key: "merchant|usd", name });

        expect(outcome.answer).toMatchObject({ domain, merchantName });
    });

    it("verifies an absolute DNS name from search against the same bare logo key", async () => {
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain: "www.farmatodo.com." }, [
            "https://www.farmatodo.com./tiendas",
        ]);
        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.answer.domain).toBe("farmatodo.com");
        expect(outcome.candidate.domain).toBe("farmatodo.com");
    });

    it("drops Gemini's grounding redirects, so they cannot corroborate google.com", async () => {
        const redirect = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC123";
        const grounding = lookupModel(CONFIDENT_PAYLOAD, [redirect]);

        const outcome = await callLookup(grounding, BASE_ARGS);

        expect(outcome.sources).toStrictEqual([]);
    });

    it("returns the storefront when only its corroborated logo is usable", async () => {
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, alternateDomain: "www.farmatodo.com.ve" }, [
            "https://farmatodo.com/",
            "https://store.farmatodo.com.ve/offers",
        ]);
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
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain, merchantName: "El Rincón" }, [
            `https://${domain}/menu`,
        ]);
        const outcome = await runEdge(
            runGroundedLookupCall(grounding.model, { income: false, key: "el rincon", name: "El Rincón" }, (site) =>
                Effect.succeed(site === domain ? "none" : "found")
            )
        );
        expect(outcome.answer.domain).toBe(expected);
        expect(outcome.candidate.domain).toBe(expected);
    });

    it("gives the person a merchant's site whose logo check failed, and keeps it off the shared list", async () => {
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/"]);
        const outcome = await runEdge(
            runGroundedLookupCall(grounding.model, BASE_ARGS, () => Effect.succeed("unknown"))
        );
        expect(outcome.answer.domain).toBe("farmatodo.com");
        expect(outcome.candidate.domain).toBeNull();
    });

    it("does not probe an unsupported alternate when the main site has no logo", async () => {
        const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, alternateDomain: "unrelated.example" }, [
            "https://farmatodo.com/",
            "https://directory.example/unrelated.example",
        ]);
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

describe("what leaves the note", () => {
    const NOTE = {
        ...BASE_ARGS,
        name: "Farmatodo, pastillas de Andrea",
        categoryTree: [{ children: [], name: "Mamá" }],
    };
    const named = { ...CONFIDENT_PAYLOAD, categoryName: "Mamá", tags: ["pastillas", "Andrea"] };

    it("gives the call that searches the business alone, and the call that reads the note no search", async () => {
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/"], named);

        const outcome = await callLookup(grounding, NOTE);

        const [naming, searching] = grounding.requests;
        expect(naming?.tools ?? []).toStrictEqual([]);
        expect(searching?.tools).toHaveLength(1);
        expect(JSON.parse(String(searching?.messages[0]?.content))).toMatchObject({ name: "Farmatodo" });
        expect(JSON.stringify([searching?.messages, searching?.systemPrompts])).not.toMatch(/Andrea|pastillas|Mamá/u);
        expect(outcome.answer).toMatchObject({ categoryName: "Mamá", domain: "farmatodo.com", tags: named.tags });
    });

    it("shares the search's answer under the business, with nothing else the person wrote", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/"], named);

        await t.action(async (ctx) =>
            callRun(ctx, { ...NOTE, currency: "VES", key: "farmatodo pastillas de andrea|ves" }, grounding)
        );

        const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
        expect(rows.map(({ key }) => key)).toStrictEqual(["farmatodo|ves"]);
        expect(JSON.stringify(rows)).not.toMatch(/andrea|pastillas|mamá/iu);
    });

    it("does not share a name no search result says", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const share = async (merchantName: string) => {
            const page = { title: "Hamburguesas El Corral | Colombia", url: "https://elcorral.com/" };
            const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain: "elcorral.com", merchantName }, [page]);
            await t.action(async (ctx) =>
                callRun(ctx, { ...BASE_ARGS, key: merchantName, name: merchantName }, grounding)
            );
        };

        await share("El Corral Pedro");
        await share("Hamburguesas El Corral");

        const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
        expect(rows.map(({ key }) => key)).toStrictEqual(["hamburguesas el corral"]);
    });

    it.each([
        null,
        "Pago a Andrea por la cena del viernes en casa",
        "El Corral con Pedro",
        "andrea@example.com",
        "Andrea 0414 555",
    ])("searches for nothing when the name found is %s", async (merchantName) => {
        const grounding = searchModel({ text: JSON.stringify({ ...CONFIDENT_PAYLOAD, merchantName }) });

        const outcome = await callLookup(grounding, { ...BASE_ARGS, name: "Andrea" });

        expect(grounding.requests).toHaveLength(1);
        expect(outcome.candidate.key).toBe("");
    });

    it.each([
        ["Farmatodo", "Luna Café", null],
        ["Luna", "Luna Café", "lunacafe.com"],
        ["Luna Café Norte", "Luna Café", null],
    ])("for %s, a search that answers for %s gives the site %s", async (asked, found, domain) => {
        const site = { ...CONFIDENT_PAYLOAD, domain: "lunacafe.com", merchantName: found };
        const grounding = lookupModel(site, ["https://lunacafe.com/"], { ...site, merchantName: asked });

        const outcome = await callLookup(grounding, { ...BASE_ARGS, name: asked });

        expect(outcome.answer.domain).toBe(domain);
        expect(outcome.candidate.domain).toBe(domain);
    });

    it("keeps what the naming call learned when the search fails", async () => {
        const grounding = searchModel({ text: JSON.stringify(named) }, fails("network down"));

        const outcome = await callLookup(grounding, NOTE);

        expect(outcome.answer).toMatchObject({ categoryName: "Mamá", domain: null, merchantName: "Farmatodo" });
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
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/about"]);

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
        const grounding = lookupModel(CONFIDENT_PAYLOAD, ["https://farmatodo.com/"]);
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
        const text = JSON.stringify(CONFIDENT_PAYLOAD);
        const grounding = searchModel({ text }, { text });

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
            const grounding = lookupModel({ ...CONFIDENT_PAYLOAD, domain }, [sourceUrl]);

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
        const site = {
            categoryName: "Travel",
            domain: "care4bag.gr",
            domainConfidence: "high",
            emoji: null,
            merchantName: "Care4Bag",
            tags: ["luggage"],
        };
        const grounding = lookupModel(site, ["https://www.care4bag.gr/"], { ...site, categoryName: "Trips" });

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
            categoryName: "Trips",
            domain: "care4bag.gr",
            domainConfidence,
            merchantName: "Care4Bag",
            tags: [],
        };
        const grounding = lookupModel(result, [source]);
        const outcome = await callLookup(grounding, TREE_ARGS);

        expect(outcome.answer).toMatchObject({ categoryName: "Trips", domain: null, merchantName: "Care4Bag" });
        expect(outcome.candidate.domain).toBeNull();
    });

    it("keeps the first category in the owner's language separate from the shared category", async () => {
        const result = {
            categoryName: "Healthcare",
            domain: "WWW.FARMATODO.COM",
            domainConfidence: "medium",
            merchantName: "Farmatodo",
            tags: [],
        };
        const grounding = lookupModel(result, ["https://tienda.farmatodo.com/"], { ...result, categoryName: "Salud" });
        const outcome = await callLookup(grounding, { ...BASE_ARGS, categoryTree: [], locale: "es-VE" });

        expect(outcome.answer).toMatchObject({ categoryName: "Salud", domain: "farmatodo.com" });
        expect(outcome.candidate.categoryName).toBe("Healthcare");
    });

    it("drops even a high-confidence domain if the provider returns no sources", async () => {
        const text = JSON.stringify({
            categoryName: "Trips",
            domain: "care4bag.com",
            domainConfidence: "high",
            merchantName: "Care4Bag",
            tags: [],
        });
        const grounding = searchModel({ text }, { text });

        const outcome = await callLookup(grounding, TREE_ARGS);

        expect(outcome.answer.domain).toBeNull();
    });
});
