/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import workpoolTest from "@convex-dev/workpool/test";
import type { TextModel } from "@outlayr/ai/model";
import { answers, fails, fakeModel, searched } from "@outlayr/ai/testing";
import type { FakeResponseStep } from "@outlayr/ai/testing";
import type { Route } from "@outlayr/model-router/route";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import { knowledgeKeys } from "@outlayr/money/merchant-key";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, describe, expect, it, test, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { resolveJob } from "./enrichmentQueue";
import { authenticatedAs, grantPro, logoResponse, modules, seedAuthUser, seedProUser } from "./test.helpers";

const ENQUEUE_ARGS = {
    aiConsent: AI_CONSENT_VERSION,
    categoryTree: [{ children: [], name: "Travel" }],
    currency: "EUR",
    groundedLookup: true,
    income: false,
    localId: "tx-1",
    name: "CARE4BAG AE",
};

function setup() {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    workpoolTest.register(t, "enrichmentPool");
    return t;
}

function tiered(...responses: FakeResponseStep[]) {
    const { model, requests } = fakeModel(responses, { repeat: true });
    const fast = (chosen: Route) =>
        Effect.succeed(Option.some<TextModel>({ ...model, modelId: `fake-${chosen.model}`, route: chosen }));
    return { fast, requests };
}

const fastModel = (payload: unknown) => tiered(answers(payload)).fast;

function queuedRow(overrides: Partial<Doc<"enrichmentJobs">>): Doc<"enrichmentJobs"> {
    return {
        _creationTime: 0,
        // SAFETY: resolveJob never reads the id; a fixture needs no real document.
        _id: "job" as Doc<"enrichmentJobs">["_id"],
        categoryTree: [{ children: [], name: "Travel" }],
        currency: "EUR",
        grounded: false,
        income: false,
        localId: "tx-1",
        name: "CARE4BAG AE",
        status: "queued",
        userId: "user",
        ...overrides,
    };
}

describe("enqueue", () => {
    it("keeps one queued job per transaction, the latest ask replacing an earlier one", async () => {
        const t = setup();
        const asUser = authenticatedAs(t, await seedProUser(t));

        await asUser.mutation(api.enrichmentQueue.enqueue, ENQUEUE_ARGS);
        await asUser.mutation(api.enrichmentQueue.enqueue, { ...ENQUEUE_ARGS, name: "AIRBNB * HMASFW2JP2" });

        const jobs = await t.run((ctx) => ctx.db.query("enrichmentJobs").collect());
        expect(jobs).toHaveLength(1);
        expect(jobs[0]).toMatchObject({ grounded: true, name: "AIRBNB * HMASFW2JP2", status: "queued" });
    });

    it("keeps a free account's job off the web", async () => {
        const t = setup();
        const asUser = authenticatedAs(t, await seedAuthUser(t));

        await asUser.mutation(api.enrichmentQueue.enqueue, ENQUEUE_ARGS);

        const [job] = await t.run((ctx) => ctx.db.query("enrichmentJobs").collect());
        expect(job?.grounded).toBeFalsy();
    });

    it("keeps the person behind a bank email's transfer off the web, and only that entry", async () => {
        const t = setup();
        const seeded = await seedProUser(t);
        const asUser = authenticatedAs(t, seeded);
        await t.run((ctx) =>
            ctx.db.insert("emailEntries", {
                accountId: null,
                bank: "Banesco",
                date: 1,
                elsewhere: false,
                fee: 0,
                key: "m1",
                kind: "out",
                localId: "from-email",
                localTime: null,
                money: { amount: 5, currency: "USD" },
                origin: "filed",
                otherId: null,
                person: true,
                received: null,
                reference: null,
                toSelf: null,
                trust: "verified",
                userId: seeded.userId,
            })
        );

        await asUser.mutation(api.enrichmentQueue.enqueue, {
            ...ENQUEUE_ARGS,
            localId: "from-email",
            name: "Ana Prueba",
        });
        await asUser.mutation(api.enrichmentQueue.enqueue, { ...ENQUEUE_ARGS, localId: "by-hand", name: "Ana Prueba" });

        const [email, typed] = await t.run((ctx) => ctx.db.query("enrichmentJobs").collect());
        expect(email).toMatchObject({ grounded: false, localId: "from-email", person: true });
        expect(typed).toMatchObject({ grounded: true, localId: "by-hand" });
        expect(typed?.person).toBeUndefined();
    });

    it("queues nothing from a build that asked about other AI providers", async () => {
        const t = setup();
        const asUser = authenticatedAs(t, await seedProUser(t));
        const { aiConsent: _consent, ...oldBuild } = ENQUEUE_ARGS;

        await expect(asUser.mutation(api.enrichmentQueue.enqueue, oldBuild)).resolves.toBeFalsy();
        await expect(t.run((ctx) => ctx.db.query("enrichmentJobs").collect())).resolves.toHaveLength(0);
    });

    it("queues a guest's job only once it holds Pro", async () => {
        const t = setup();
        const seeded = await seedAuthUser(t, { guest: true });
        const asGuest = authenticatedAs(t, seeded);

        await expect(asGuest.mutation(api.enrichmentQueue.enqueue, ENQUEUE_ARGS)).resolves.toBeFalsy();
        await grantPro(t, seeded);
        await expect(asGuest.mutation(api.enrichmentQueue.enqueue, ENQUEUE_ARGS)).resolves.toBeTruthy();
    });

    it("refuses a caller with no session", async () => {
        const t = setup();

        await expect(t.mutation(api.enrichmentQueue.enqueue, ENQUEUE_ARGS)).rejects.toThrow("Unauthenticated");
    });
});

describe(resolveJob, () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("answers from published knowledge without asking a model", async () => {
        const t = setup();
        await t.run((ctx) =>
            ctx.db.insert("merchantKnowledge", {
                categoryName: "Travel",
                domain: "care4bag.gr",
                emoji: null,
                key: "care4bag ae|eur",
                merchantName: "Care4Bag",
                modelId: "test",
                parentCategoryName: null,
                resolvedAt: Date.now(),
                tags: ["luggage"],
            })
        );
        const silent = tiered(fails("no model call expected")).fast;

        const answer = await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ grounded: true }), { fast: silent }))
        );

        expect(answer).toMatchObject({
            categoryName: "Travel",
            domain: "care4bag.gr",
            isNewCategory: false,
            merchantName: "Care4Bag",
        });
    });

    it("tags a known merchant whose row predates tag languages, and keeps the tags for the next job", async () => {
        const t = setup();
        await t.run((ctx) =>
            ctx.db.insert("merchantKnowledge", {
                categoryName: "Travel",
                domain: "care4bag.gr",
                emoji: null,
                key: "care4bag ae|eur",
                merchantName: "Care4Bag",
                modelId: "test",
                parentCategoryName: null,
                resolvedAt: Date.now(),
                tags: ["luggage"],
            })
        );
        const fast = fastModel({ categoryName: "Shopping", domain: null, isNewCategory: true, tags: ["equipaje"] });

        const first = await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ locale: "es-VE" }), { fast }))
        );
        const silent = tiered(fails("no model call expected")).fast;
        const second = await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ locale: "es-ES" }), { fast: silent }))
        );

        expect(first).toMatchObject({ categoryName: "Travel", domain: "care4bag.gr", tags: ["equipaje"] });
        expect(second).toMatchObject({ categoryName: "Travel", tags: ["equipaje"] });
    });

    it("searches the web for a merchant once a day, leaving later jobs to the fast model", async () => {
        const t = setup();
        const unproven = { categoryName: null, domain: null, merchantName: "Care4Bag", tags: [] };
        const grounding = fakeModel([answers(unproven), searched(JSON.stringify(unproven), []), fails("asked again")], {
            feature: "grounded_lookup",
            repeat: true,
            webSearch: true,
        });
        const fast = fastModel({
            brand: "Care4Bag",
            categoryName: "Travel",
            domain: null,
            domainConfidence: "low",
            isNewCategory: false,
            tags: [],
        });
        const resolve = () =>
            t.action((ctx) =>
                Effect.runPromise(
                    resolveJob(ctx, queuedRow({ grounded: true }), {
                        fast,
                        grounded: grounding.model,
                    })
                )
            );

        await resolve();
        const retry = await resolve();

        expect(grounding.requests).toHaveLength(2);
        expect(retry).toMatchObject({ categoryName: "Travel", merchantName: "Care4Bag" });
    });

    it("keeps a row off the web when its owner withdrew consent, and still names the merchant", async () => {
        const t = setup();
        const fast = fastModel({
            brand: "Care4Bag",
            categoryName: "Travel",
            domain: null,
            domainConfidence: "low",
            isNewCategory: false,
            tags: ["luggage"],
        });

        const answer = await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ grounded: false }), { fast }))
        );

        expect(answer).toMatchObject({ categoryName: "Travel", domain: null, merchantName: "Care4Bag" });
    });
});

describe("shared answers", () => {
    it.each([null, "Paycheck"])(
        "keeps a grounded expense private when the shared category is %s",
        async (categoryName) => {
            vi.stubGlobal("fetch", () => Promise.resolve(logoResponse()));
            const t = setup();
            const response = {
                categoryName: "Travel",
                domain: "care4bag.gr",
                domainConfidence: "high",
                merchantName: "Care4Bag",
                tags: ["luggage"],
            };
            const site = searched(JSON.stringify({ ...response, categoryName }), ["https://www.care4bag.gr/"]);
            const { model } = fakeModel([answers(response), site], { feature: "grounded_lookup", webSearch: true });

            const answer = await t.action((ctx) =>
                Effect.runPromise(resolveJob(ctx, queuedRow({ grounded: true }), { grounded: model }))
            );

            expect(answer).toMatchObject({ categoryName: "Travel", domain: "care4bag.gr", isNewCategory: false });
            await expect(t.run((ctx) => ctx.db.query("merchantKnowledge").first())).resolves.toBeNull();
            await expect(t.run((ctx) => ctx.db.query("groundedSpend").first())).resolves.toMatchObject({
                published: false,
            });
        }
    );

    it("a model answer is kept under the merchant's aliases, so another descriptor for it hits", async () => {
        const t = setup();
        const fast = fastModel({
            brand: "Airbnb",
            categoryName: "Travel",
            domain: "airbnb.com",
            domainConfidence: "high",
            isNewCategory: false,
            tags: ["lodging"],
        });

        await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ grounded: false, name: "AIRBNB * HMASFW2JP2" }), { fast }))
        );

        const later = await t.query(internal.merchantKnowledge.lookup, {
            keys: knowledgeKeys("AIRBNB * ZX81KQ7", "EUR"),
            now: Date.now(),
        });
        expect(later).toMatchObject({ domain: "airbnb.com", merchantName: "Airbnb", source: "model" });
    });

    it.each([false, true])(
        "gives a private note the site filed under its business (web lookup: %s)",
        async (grounded) => {
            const t = setup();
            await t.mutation(internal.merchantKnowledge.record, {
                categoryName: "Travel",
                domain: "care4bag.gr",
                emoji: null,
                keys: ["care4bag|eur"],
                merchantName: "Care4Bag",
                modelId: "test",
                parentCategoryName: null,
                resolvedAt: Date.now(),
                source: "web",
                tags: [],
            });
            const noSite = { categoryName: "Travel", domain: null, domainConfidence: "low", tags: [] };
            const fast = fastModel({ ...noSite, brand: "Care4Bag", isNewCategory: false });
            const found = { ...noSite, merchantName: "Care4Bag" };
            const web = fakeModel([answers(found), searched(JSON.stringify(found), [])], {
                feature: "grounded_lookup",
                webSearch: true,
            });

            const answer = await t.action((ctx) =>
                Effect.runPromise(
                    resolveJob(ctx, queuedRow({ grounded, name: "Care4Bag con Pedro" }), { fast, grounded: web.model })
                )
            );

            expect(web.requests).toHaveLength(grounded ? 2 : 0);
            expect(answer).toMatchObject({ domain: "care4bag.gr" });
            const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
            expect(rows.map(({ key }) => key)).toStrictEqual(["care4bag|eur"]);
        }
    );

    it.each([
        ["Care4Bag maleta de Pedro", "Care4Bag", ["care4bag|eur"]],
        ["Care4Bag 💍", "Care4Bag", ["care4bag|eur"]],
        ["Care4Bag maleta de Pedro", "Care4Bag Pedro", []],
        ["Care4Bag para Pedro", "Care4Bag para Pedro", []],
    ])("shares nothing a note adds: %s, read as %s", async (name, brand, keys) => {
        const t = setup();
        const answer = {
            brand,
            categoryName: "Travel",
            domain: "care4bag.gr",
            domainConfidence: "high",
            emoji: "💍",
            isNewCategory: false,
            tags: ["maleta", "Pedro"],
        };

        await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ locale: "es-VE", name }), { fast: fastModel(answer) }))
        );

        const rows = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
        expect(rows.map(({ key }) => key)).toStrictEqual(keys);
        expect(JSON.stringify(rows)).not.toMatch(/maleta|pedro|💍/iu);
    });

    it("categorizes a person's transfer without publishing the name", async () => {
        const t = setup();
        const payload = {
            brand: "Ana Prueba",
            categoryName: "Travel",
            domain: "ana.example",
            domainConfidence: "high",
            isNewCategory: false,
            tags: ["friend"],
        };
        const row = queuedRow({ name: "Ana Prueba", person: true });

        const answer = await t.action((ctx) => Effect.runPromise(resolveJob(ctx, row, { fast: fastModel(payload) })));

        expect(answer).toMatchObject({ categoryName: "Travel" });
        await expect(t.run((ctx) => ctx.db.query("merchantKnowledge").collect())).resolves.toStrictEqual([]);
    });

    it("keeps an answer filed under a category of the owner's own off the shared table", async () => {
        const t = setup();
        const fast = fastModel({
            brand: "Care4Bag",
            categoryName: "Trips",
            domain: "care4bag.gr",
            domainConfidence: "high",
            isNewCategory: true,
            tags: [],
        });

        await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ categoryTree: [{ children: [], name: "Trips" }] }), { fast }))
        );

        await expect(t.run((ctx) => ctx.db.query("merchantKnowledge").collect())).resolves.toStrictEqual([]);
    });
});

test("a failed job throws without the provider's own error, which Convex would log", async () => {
    const t = setup();
    vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
    vi.stubGlobal("fetch", () =>
        Promise.resolve(Response.json({ error: { message: "Ana Prueba 1234.56" }, type: "error" }, { status: 400 }))
    );
    const { _creationTime, _id, ...row } = queuedRow({});
    const jobId = await t.run((ctx) => ctx.db.insert("enrichmentJobs", row));

    const failure = await t.action(internal.enrichmentQueue.work, { jobId }).catch(String);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();

    expect(failure).toContain("Model call failed");
    expect(failure).not.toContain("Ana Prueba");
});

describe("model route", () => {
    it("falls back to the fast model for a grounded job when the search budget is zero", async () => {
        const t = setup();
        const { model } = fakeModel([fails()], { feature: "grounded_lookup", webSearch: true });
        const fast = fastModel({ categoryName: "Travel", domain: null, isNewCategory: false, tags: [] });
        const config = ConfigProvider.fromEnv({ env: { GROUNDED_BUDGET_MICROS: "0" } });
        const answer = await t.action((ctx) =>
            Effect.runPromise(
                resolveJob(ctx, queuedRow({ grounded: true }), { fast, grounded: model }).pipe(
                    Effect.provideService(ConfigProvider.ConfigProvider, config)
                )
            )
        );

        expect(answer).toMatchObject({ categoryName: "Travel" });
        await expect(t.run((ctx) => ctx.db.query("groundedSpend").first())).resolves.toBeNull();
    });

    const sharedModelId = async (t: ReturnType<typeof setup>, env: Record<string, string> = {}) => {
        const fast = fastModel({
            brand: "Care4Bag",
            categoryName: "Travel",
            domain: "care4bag.gr",
            domainConfidence: "high",
            isNewCategory: true,
            tags: [],
        });
        const config = ConfigProvider.fromEnv({ env });
        await t.action((ctx) =>
            Effect.runPromise(
                resolveJob(ctx, queuedRow({ categoryTree: [] }), { fast }).pipe(
                    Effect.provideService(ConfigProvider.ConfigProvider, config)
                )
            )
        );
        const [known] = await t.run((ctx) => ctx.db.query("merchantKnowledge").collect());
        return known?.modelId;
    };

    it("retries a new-category answer on Sonnet while the budget is open", async () => {
        await expect(sharedModelId(setup())).resolves.toBe("fake-standard");
    });

    it("keeps the Haiku answer when the Sonnet retry fails", async () => {
        const t = setup();
        const haiku = answers({
            brand: "Care4Bag",
            categoryName: "Luggage",
            domain: null,
            isNewCategory: true,
            tags: [],
        });
        const { fast, requests } = tiered(haiku, fails("overloaded"));

        const answer = await t.action((ctx) =>
            Effect.runPromise(resolveJob(ctx, queuedRow({ categoryTree: [] }), { fast }))
        );

        expect(requests).toHaveLength(2);
        expect(answer).toMatchObject({ categoryName: "Luggage", isNewCategory: true, merchantName: "Care4Bag" });
    });

    it("keeps a background job off Sonnet once GROUNDED_BUDGET_MICROS closes the budget", async () => {
        await expect(sharedModelId(setup(), { GROUNDED_BUDGET_MICROS: "0" })).resolves.toBe("fake-fast");
    });
});

describe("results and ack", () => {
    it("hand back only the caller's answered jobs, and forget the acknowledged ones", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        const other = await seedAuthUser(t);
        const answer = {
            categoryName: "Travel",
            domain: "care4bag.gr",
            emoji: null,
            isNewCategory: false,
            merchantName: "Care4Bag",
            parentCategoryName: null,
            tags: [],
        };
        await t.run(async (ctx) => {
            const base = { categoryTree: [], grounded: false, income: false, name: "CARE4BAG AE" };
            await ctx.db.insert("enrichmentJobs", {
                ...base,
                localId: "done",
                result: answer,
                status: "done",
                userId: owner.userId,
            });
            await ctx.db.insert("enrichmentJobs", {
                ...base,
                localId: "queued",
                status: "queued",
                userId: owner.userId,
            });
            await ctx.db.insert("enrichmentJobs", {
                ...base,
                localId: "theirs",
                result: answer,
                status: "done",
                userId: other.userId,
            });
        });
        const asOwner = authenticatedAs(t, owner);

        await expect(asOwner.query(api.enrichmentQueue.results, {})).resolves.toStrictEqual([
            { localId: "done", name: "CARE4BAG AE", result: answer },
        ]);

        await asOwner.mutation(api.enrichmentQueue.ack, { localIds: ["done", "queued"] });

        const left = await t.run((ctx) => ctx.db.query("enrichmentJobs").collect());
        expect(left.map((row) => row.localId).sort()).toStrictEqual(["queued", "theirs"]);
    });
});
