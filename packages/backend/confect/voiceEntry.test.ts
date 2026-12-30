/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { resolveTextModel } from "@outlayr/ai/model";
import type { SpeechModel } from "@outlayr/ai/speech";
import { answers, fails, fakeModel } from "@outlayr/ai/testing";
import type { FakeResponseStep } from "@outlayr/ai/testing";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { MAX_AUDIO_BYTES } from "./lib/captureArgs";
import { FREE_CAPTURE_CONFIG } from "./lib/captures";
import { namesWithinBudget } from "./lib/ledgerPrompt";
import { fixedBurst, perUserBurst } from "./lib/limits";
import { runEdge } from "./lib/runEdge";
import { MAX_DICTATION_PREVIEWS } from "./lib/voiceDraft";
import { DELETE_BATCH } from "./lib/voiceThreads";
import { reader } from "./limits";
import { authenticatedAs, seedAuthUser } from "./test.helpers";
import {
    CONTEXT_TURNS,
    ENDED_THREAD_GRACE_MS,
    MAX_DICTATION_TAKES,
    normalizeDraft,
    proposeDraft,
    normalizeQuotes,
    PROPOSE_DRAFT_TOOL,
    rateLimiter,
    sameWords,
    THREAD_TTL_MS,
    transcribeClip,
} from "./voiceEntry";

vi.mock(import("@outlayr/ai/model"), async (importOriginal) => ({
    ...(await importOriginal()),
    resolveTextModel: vi.fn<typeof resolveTextModel>(),
}));

const modules = import.meta.glob("../convex/**/*.ts");

function gate() {
    let release = () => {};
    const wait = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { release, wait };
}

function stubModel(...responses: FakeResponseStep[]) {
    const fake = fakeModel(responses, { feature: "voice_entry", repeat: true });
    vi.mocked(resolveTextModel).mockImplementation((chosen) =>
        Effect.succeed(Option.some({ ...fake.model, route: chosen }))
    );
    return fake.requests;
}

beforeEach(() => {
    stubModel(fails("unexpected model call"));
});

function harness() {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    return t;
}

type Harness = ReturnType<typeof harness>;

const threadRow = (t: Harness, threadId: string) =>
    t.run(async (ctx) => {
        const id = ctx.db.normalizeId("voiceThreads", threadId);
        return id === null ? null : await ctx.db.get(id);
    });

const turnCount = async (t: Harness) => (await t.run((ctx) => ctx.db.query("voiceTurns").collect())).length;

const sayInto = (t: Harness, threadId: string, said: string, turns = 1) =>
    t.run(async (ctx) => {
        const id = ctx.db.normalizeId("voiceThreads", threadId);
        if (id === null) {
            throw new Error("Expected a voice thread");
        }
        const first = (
            await ctx.db
                .query("voiceTurns")
                .withIndex("by_threadId_and_order", (q) => q.eq("threadId", id))
                .collect()
        ).length;
        for (let order = first; order < first + turns; order += 1) {
            await ctx.db.insert("voiceTurns", { order, said, threadId: id });
        }
    });

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function mockTranscriber(transcriber: SpeechModel["transcriber"]): SpeechModel {
    return { modelId: "mock", provider: "elevenlabs", realtime: Option.none(), transcriber };
}

const hearing = (text: string) => mockTranscriber(async () => ({ id: "mock", model: "mock", text }));

const CLIP = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 77, 52, 65, 32]).buffer;

const BASE_ARGS = {
    accounts: ["Amex", "Checking"],
    categoryTree: [
        { children: ["Coffee"], name: "Food" },
        { children: [], name: "Groceries" },
    ],
    currency: "USD",
    today: "2026-09-03",
};

const MODEL_ANSWER = {
    accountName: "Amex",
    amount: 12.5,
    categoryName: "Coffee",
    correction: false,
    currency: null,
    date: "2026-09-02",
    details: null,
    domain: "starbucks.com",
    fields: ["accountName", "amount", "categoryName", "date", "merchant"] as const,
    found: true,
    kind: "expense" as const,
    merchant: "Starbucks",
    recurrence: null,
    toAccountName: null,
};

describe("namesWithinBudget", () => {
    it("bounds each name's length, a branch's children, and the total, not just the counts the args allow", () => {
        expect(namesWithinBudget(BASE_ARGS.categoryTree, BASE_ARGS.accounts)).toBeTruthy();
        expect(namesWithinBudget([{ children: [], name: "x".repeat(81) }], [])).toBeFalsy();
        expect(namesWithinBudget([], ["y".repeat(81)])).toBeFalsy();
        const wide = { children: Array.from({ length: 51 }, (_, i) => `c${i}`), name: "Wide" };
        expect(namesWithinBudget([wide], [])).toBeFalsy();
        const many = Array.from({ length: 150 }, (_, i) => ({ children: ["a", "b"], name: `p${i}` }));
        expect(namesWithinBudget(many, [])).toBeFalsy();
    });
});

describe("normalizeQuotes", () => {
    it("keeps only phrases that are in the sentence, whatever their case, trimmed", () => {
        const sentence = "Gasté doce cincuenta en Starbucks ayer con la Visa";
        expect(
            normalizeQuotes(
                [
                    { field: "amount", text: " Doce cincuenta " },
                    { field: "merchant", text: "Starbucks Coffee" },
                    { field: "account", text: "la Visa" },
                    { field: "date", text: "" },
                    { field: "category", text: sentence.repeat(2) },
                ],
                sentence
            )
        ).toStrictEqual([
            { field: "amount", text: "Doce cincuenta" },
            { field: "account", text: "la Visa" },
        ]);
        expect(normalizeQuotes(undefined, sentence)).toStrictEqual([]);
    });
});

describe("normalizeDraft", () => {
    it("keeps the amount of a new purchase when only the merchant is marked", () => {
        const proposal = proposeDraft({ ...MODEL_ANSWER, fields: ["merchant"] }, BASE_ARGS, "Starbucks 12.50");
        expect(proposal.draft?.amount).toBe(12.5);
    });

    it.each([
        ["EUR", "Pagué veinte euros por el bus", "EUR"],
        ["BRL", "Pagué siete por el partido del Real Madrid", null],
        ["BRL", "Paguei um real pelo café", "BRL"],
        ["JPY", "バスに20円払った", "JPY"],
        ["KRW", "버스에 5000원을 썼어", "KRW"],
    ] as const)("checks whether the new transcript repeats %s in %s", (currency, sentence, expected) => {
        const answer = { ...MODEL_ANSWER, currency };
        const previous = normalizeDraft(answer, BASE_ARGS);
        const proposal = proposeDraft(
            { ...answer, amount: 20, fields: ["amount", "merchant"], merchant: "Bus" },
            BASE_ARGS,
            sentence,
            previous ?? undefined
        );
        expect(proposal.draft?.currency).toBe(expected);
    });

    it("drops a listed but empty currency only when the sentence or a correction names one", () => {
        const answer = { ...MODEL_ANSWER, fields: [...MODEL_ANSWER.fields, "currency", "details"] as const };
        expect(proposeDraft(answer, BASE_ARGS, "Twelve fifty at Starbucks").draft).toMatchObject({
            amount: 12.5,
            currency: null,
        });
        const named = ["Doce cincuenta euros en", "Doce pesos en", "Zwölf Franken bei", "12.50 CHF at", "₹12 at"];
        const kept = named.filter((words) => proposeDraft(answer, BASE_ARGS, `${words} Starbucks`).draft !== null);
        expect(kept).toStrictEqual([]);
        const previous = normalizeDraft(MODEL_ANSWER, BASE_ARGS) ?? undefined;
        const corrected = { ...answer, correction: true, fields: ["currency"] as const };
        expect(proposeDraft(corrected, BASE_ARGS, "No, en pesos", previous).draft).toBeNull();
    });

    it("keeps a foreign currency missing from the first turn's field list", () => {
        const proposal = proposeDraft({ ...MODEL_ANSWER, currency: "EUR" }, BASE_ARGS, "Paid 12.50 euros");
        expect(proposal.draft?.currency).toBe("EUR");
    });

    it("keeps a well-formed answer whole, including the spoken account and yesterday's date", () => {
        expect(normalizeDraft(MODEL_ANSWER, BASE_ARGS)).toStrictEqual({
            accountName: "Amex",
            amount: 12.5,
            categoryName: "Coffee",
            currency: null,
            date: "2026-09-02",
            details: null,
            domain: "starbucks.com",
            income: false,
            kind: "entry",
            merchant: "Starbucks",
            parentCategoryName: null,
            recurrence: null,
        });
    });

    it("a domain is kept as a bare host; a url is trimmed to one; junk is dropped; a transfer has none", () => {
        const at = (domain: string | null) => normalizeDraft({ ...MODEL_ANSWER, domain }, BASE_ARGS);
        expect(at("https://www.Carrefour.es/shop")).toMatchObject({ domain: "carrefour.es" });
        expect(at("https://img.logo.dev/carrefour.es")).toMatchObject({ domain: null });
        expect(at("mercadona")).toMatchObject({ domain: null });
        expect(at("not a host")).toMatchObject({ domain: null });
        const moved = { ...MODEL_ANSWER, kind: "transfer" as const, toAccountName: "Amex" };
        expect(normalizeDraft(moved, BASE_ARGS)).not.toHaveProperty("domain");
    });

    it("a spoken cadence is kept, its count rounded and clamped; a transfer never repeats", () => {
        const twoWeeks = { every: 2, unit: "week" as const };
        expect(normalizeDraft({ ...MODEL_ANSWER, recurrence: twoWeeks }, BASE_ARGS)).toMatchObject({
            recurrence: twoWeeks,
        });
        expect(normalizeDraft({ ...MODEL_ANSWER, recurrence: { every: 0.2, unit: "month" } }, BASE_ARGS)).toMatchObject(
            { recurrence: { every: 1, unit: "month" } }
        );
        const moved = { ...MODEL_ANSWER, kind: "transfer" as const, recurrence: twoWeeks, toAccountName: "Amex" };
        expect(normalizeDraft(moved, BASE_ARGS)).not.toHaveProperty("recurrence");
    });

    it("a transfer carries both account names and nothing a ledger row would need", () => {
        const answer = {
            ...MODEL_ANSWER,
            accountName: "checking",
            amount: 500,
            categoryName: "Coffee",
            kind: "transfer" as const,
            merchant: null,
            toAccountName: "Amex",
        };
        expect(normalizeDraft(answer, BASE_ARGS)).toStrictEqual({
            amount: 500,
            currency: null,
            date: "2026-09-02",
            details: null,
            fromAccountName: "Checking",
            kind: "transfer",
            toAccountName: "Amex",
        });
    });

    it("income is the kind, not a flag the model can leave unset", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, kind: "income" }, BASE_ARGS)).toMatchObject({
            income: true,
            kind: "entry",
        });
    });

    it("keeps an unknown account as spoken and case-folds the known names", () => {
        const answer = { ...MODEL_ANSWER, accountName: "Visa", categoryName: "groceries" };
        expect(normalizeDraft(answer, BASE_ARGS)).toMatchObject({ accountName: "Visa", categoryName: "Groceries" });
        expect(normalizeDraft({ ...MODEL_ANSWER, accountName: "amex" }, BASE_ARGS)).toMatchObject({
            accountName: "Amex",
        });
    });

    it("proposes a new category with a new parent, and never nests under a subcategory", () => {
        const proposed = { ...MODEL_ANSWER, categoryName: "Car maintenance", parentCategoryName: "Vehicle" };
        expect(normalizeDraft(proposed, BASE_ARGS)).toMatchObject({
            categoryName: "Car maintenance",
            parentCategoryName: "Vehicle",
        });
        const underKnown = { ...MODEL_ANSWER, categoryName: "Toys", parentCategoryName: "food" };
        expect(normalizeDraft(underKnown, BASE_ARGS)).toMatchObject({
            categoryName: "Toys",
            parentCategoryName: "Food",
        });
        const underChild = { ...MODEL_ANSWER, categoryName: "Toys", parentCategoryName: "Coffee" };
        expect(normalizeDraft(underChild, BASE_ARGS)).toMatchObject({ parentCategoryName: null });
    });

    it("a date outside the window, not a date, or a day the calendar lacks becomes today", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2020-01-01" }, BASE_ARGS)?.date).toBe("2026-09-03");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2026-02-31" }, BASE_ARGS)?.date).toBe("2026-09-03");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2026-08-31" }, BASE_ARGS)?.date).toBe("2026-08-31");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2026-09-10" }, BASE_ARGS)?.date).toBe("2026-09-03");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "tomorrow" }, BASE_ARGS)?.date).toBe("2026-09-03");
    });

    it("the ledger's own currency reads as null; a catalog code is kept upper-cased; an unresolved currency blocks the draft", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "usd" }, BASE_ARGS)?.currency).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "eur" }, BASE_ARGS)?.currency).toBe("EUR");
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "dollars" }, BASE_ARGS)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "rmb" }, BASE_ARGS)).toBeNull();
    });

    it("no amount, found:false, or an amount past the ledger's ceiling is null — the tool's word for unclear", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, amount: null }, BASE_ARGS)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, found: false }, BASE_ARGS)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, amount: -3 }, BASE_ARGS)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, amount: 10_000_000_000_000 }, BASE_ARGS)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, amount: 9_999_999_999_999 }, BASE_ARGS)).not.toBeNull();
    });
});

describe("proposeDraft", () => {
    it("carries miss only without a draft and only when the model found nothing", () => {
        const missing = proposeDraft(
            {
                ...MODEL_ANSWER,
                amount: null,
                fields: [],
                found: false,
                kind: null,
                merchant: null,
                miss: "amount",
            },
            BASE_ARGS,
            "gasté en Farmatodo"
        );
        expect(missing).toStrictEqual({ draft: null, miss: "amount", quotes: [] });

        const drafted = proposeDraft({ ...MODEL_ANSWER, miss: "offTopic" }, BASE_ARGS, "twelve fifty at Starbucks");
        expect(drafted.draft).not.toBeNull();
        expect(drafted).not.toHaveProperty("miss");

        const rejected = proposeDraft(
            { ...MODEL_ANSWER, currency: "RMB", miss: "amount" },
            BASE_ARGS,
            "twelve fifty in RMB"
        );
        expect(rejected).toStrictEqual({ draft: null, quotes: [] });

        const silent = proposeDraft({ ...MODEL_ANSWER, fields: [], found: false, miss: null }, BASE_ARGS, "hello");
        expect(silent).toStrictEqual({ draft: null, quotes: [] });
        expect(silent).not.toHaveProperty("miss");
    });
});

describe("transcribeClip", () => {
    it("hands back the trimmed transcript, empty for silence, and provider for a failed call", async () => {
        await expect(Effect.runPromise(transcribeClip(hearing("  hello  "), CLIP, "en-US"))).resolves.toStrictEqual({
            text: "hello",
        });
        await expect(Effect.runPromise(transcribeClip(hearing("   "), CLIP, undefined))).resolves.toStrictEqual({
            error: "empty",
        });
        const failing = mockTranscriber(async () => {
            throw new Error("down");
        });
        await expect(Effect.runPromise(transcribeClip(failing, CLIP, undefined))).resolves.toStrictEqual({
            error: "provider",
        });
    });
});

describe("voice thread + speak guard ladder", () => {
    const ACTION_ARGS = {
        accounts: BASE_ARGS.accounts,
        aiConsent: AI_CONSENT_VERSION,
        audio: CLIP,
        categoryTree: BASE_ARGS.categoryTree,
        currency: "USD",
        language: "en-US",
        threadId: "not-a-thread",
        today: "2026-09-03",
    };

    it("a signed-out caller gets no thread", async () => {
        const t = harness();
        await expect(t.mutation(api.voiceEntry.startThread, {})).resolves.toStrictEqual({
            status: "unauthenticated",
            threadId: null,
        });
    });

    it("returns notConfigured when only the transcription key is unset, never throws", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        vi.stubEnv("ELEVENLABS_API_KEY", "");
        const t = harness();
        const identity = await seedAuthUser(t);
        await expect(authenticatedAs(t, identity).action(api.voiceEntry.speak, ACTION_ARGS)).resolves.toMatchObject({
            status: "notConfigured",
        });
    });

    it("never sends a clip from a build that asked about other AI providers", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        const t = harness();
        const identity = await seedAuthUser(t);
        const { aiConsent: _consent, ...oldBuild } = ACTION_ARGS;

        await expect(authenticatedAs(t, identity).action(api.voiceEntry.speak, oldBuild)).resolves.toMatchObject({
            status: "notConfigured",
        });
    });

    it("returns invalid for an empty clip, an oversized clip, a malformed today, or a thread that is not the caller's", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        const t = harness();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const own = { ...ACTION_ARGS, threadId };
        await expect(asUser.action(api.voiceEntry.speak, { ...own, audio: new ArrayBuffer(0) })).resolves.toMatchObject(
            { status: "invalid" }
        );
        await expect(
            asUser.action(api.voiceEntry.speak, { ...own, audio: new ArrayBuffer(MAX_AUDIO_BYTES + 1) })
        ).resolves.toMatchObject({ status: "invalid" });
        await expect(asUser.action(api.voiceEntry.speak, { ...own, today: "Sept 3" })).resolves.toMatchObject({
            status: "invalid",
        });
        await expect(
            asUser.action(api.voiceEntry.speak, { ...own, language: `en-${"x".repeat(200)}` })
        ).resolves.toMatchObject({ status: "invalid" });
        const stranger = authenticatedAs(t, await seedAuthUser(t, { email: "other@example.com" }));
        await expect(stranger.action(api.voiceEntry.speak, own)).resolves.toMatchObject({ status: "invalid" });
    });

    it("another person's thread reads as empty, and only its owner can end it", async () => {
        const t = harness();
        const owner = authenticatedAs(t, await seedAuthUser(t));
        const stranger = authenticatedAs(t, await seedAuthUser(t, { email: "other@example.com" }));
        const { threadId } = await owner.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const page = { cursor: null, numItems: 10 };
        const metadata = () => threadRow(t, threadId);
        await expect(
            stranger.query(api.voiceEntry.listTurns, { paginationOpts: page, threadId })
        ).resolves.toMatchObject({ isDone: true, page: [] });
        await stranger.mutation(api.voiceEntry.endThread, { threadId });
        await expect(metadata()).resolves.toMatchObject({ userId: expect.any(String) });
        vi.useFakeTimers();
        await owner.mutation(api.voiceEntry.endThread, { threadId });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();
        await expect(metadata()).resolves.toBeNull();
    });

    it("a thread the screen never ended expires on its own, and the same subject from another issuer is a stranger", async () => {
        const t = harness();
        const identity = await seedAuthUser(t);
        const owner = authenticatedAs(t, identity);
        // Installed before the thread opens: the scheduler arms its timer at `runAfter` time.
        vi.useFakeTimers();
        const { threadId } = await owner.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const page = { cursor: null, numItems: 10 };
        const impostor = t.withIdentity({
            issuer: "https://elsewhere.example",
            sessionId: identity.sessionId,
            subject: identity.subject,
        });
        await expect(
            impostor.query(api.voiceEntry.listTurns, { paginationOpts: page, threadId })
        ).resolves.toMatchObject({ isDone: true, page: [] });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();
        await expect(threadRow(t, threadId)).resolves.toBeNull();
    });

    it("a thread spoken into keeps living: the sweep moves out past the last turn, then deletes", async () => {
        const t = harness();
        const owner = authenticatedAs(t, await seedAuthUser(t));
        vi.useFakeTimers();
        const { threadId } = await owner.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const metadata = () => threadRow(t, threadId);
        vi.advanceTimersByTime(30 * 60 * 1000);
        await sayInto(t, threadId, "twenty at netflix");
        vi.advanceTimersByTime(31 * 60 * 1000);
        await t.finishInProgressScheduledFunctions();
        await expect(metadata()).resolves.toMatchObject({ userId: expect.any(String) });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();
        await expect(metadata()).resolves.toBeNull();
        await expect(turnCount(t)).resolves.toBe(0);
    });

    it("a thread with more turns than one mutation may delete is still swept whole", async () => {
        const t = harness();
        const owner = authenticatedAs(t, await seedAuthUser(t));
        vi.useFakeTimers();
        const { threadId } = await owner.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        await sayInto(t, threadId, "twenty at netflix", DELETE_BATCH * 2 + 1);
        await owner.mutation(api.voiceEntry.endThread, { threadId });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();
        await expect(threadRow(t, threadId)).resolves.toBeNull();
        await expect(turnCount(t)).resolves.toBe(0);
    });

    it("closing the screen mid-turn leaves the thread to the turn still landing, then deletes it", async () => {
        const t = harness();
        const owner = authenticatedAs(t, await seedAuthUser(t));
        vi.useFakeTimers();
        const { threadId } = await owner.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const metadata = () => threadRow(t, threadId);
        await owner.mutation(api.voiceEntry.endThread, { threadId });
        vi.advanceTimersByTime(15_000);
        await t.finishInProgressScheduledFunctions();
        await sayInto(t, threadId, "twenty at netflix");
        vi.advanceTimersByTime(ENDED_THREAD_GRACE_MS - 15_000);
        await t.finishInProgressScheduledFunctions();
        await expect(metadata()).resolves.toMatchObject({ userId: expect.any(String) });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();
        await expect(metadata()).resolves.toBeNull();
    });

    it("opening threads is metered too: an exhausted bucket answers rateLimited and creates nothing", async () => {
        const t = harness();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const tokenIdentifier = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        if (!tokenIdentifier) {
            throw new Error("Expected an authenticated identity");
        }
        await t.run(async (ctx) =>
            rateLimiter.limit(ctx, "voiceThreadPerUser", {
                config: fixedBurst("voiceThread", false),
                count: fixedBurst("voiceThread", false).capacity,
                key: tokenIdentifier,
            })
        );
        await expect(asUser.mutation(api.voiceEntry.startThread, {})).resolves.toStrictEqual({
            status: "rateLimited",
            threadId: null,
        });
    });

    it("returns notEntitled once a free user's capture pool is spent", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        const t = harness();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const tokenIdentifier = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        if (!tokenIdentifier) {
            throw new Error("Expected an authenticated identity");
        }
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURE_CONFIG.rate,
                key: tokenIdentifier,
            })
        );
        await expect(asUser.action(api.voiceEntry.speak, { ...ACTION_ARGS, threadId })).resolves.toMatchObject({
            status: "notEntitled",
        });
    });

    it("returns rateLimited once the per-user bucket is exhausted", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        const t = harness();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const tokenIdentifier = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        if (!tokenIdentifier) {
            throw new Error("Expected an authenticated identity");
        }
        const burst = await runEdge(perUserBurst("voiceEntry", false));
        await t.run(async (ctx) =>
            rateLimiter.limit(ctx, "voiceEntryPerUser", {
                config: burst,
                count: burst.capacity,
                key: tokenIdentifier,
            })
        );
        await expect(asUser.action(api.voiceEntry.speak, { ...ACTION_ARGS, threadId })).resolves.toMatchObject({
            status: "rateLimited",
        });
    });
});

describe("openStream + speakText credits", () => {
    const TEXT_ARGS = {
        accounts: BASE_ARGS.accounts,
        aiConsent: AI_CONSENT_VERSION,
        categoryTree: BASE_ARGS.categoryTree,
        currency: "USD",
        language: "en-US",
        today: "2026-09-03",
        transcript: "twelve fifty at Starbucks",
    };

    function stubProviders() {
        const scribeCalls: (string | null)[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
                if (String(input).includes("elevenlabs.io/v1/single-use-token/realtime_scribe")) {
                    scribeCalls.push(new Headers(init?.headers).get("xi-api-key"));
                    return Response.json({ token: "sut_test" });
                }
                if (String(input).includes("/v1/speech-to-text")) {
                    return Response.json({ text: TEXT_ARGS.transcript });
                }
                return new Response("down", { status: 500 });
            })
        );
        return scribeCalls;
    }

    async function signedIn() {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        const t = harness();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const key = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        if (!key) {
            throw new Error("Expected an authenticated identity");
        }
        const remaining = () => asUser.query(api.limits.mine, {}).then((result) => result?.captures.value);
        return { asUser, key, remaining, t, threadId };
    }

    async function take(captureId?: string, dictate = false) {
        stubProviders();
        const { asUser, remaining, t, threadId: other } = await signedIn();
        const { takeId, threadId } = await asUser.action(api.voiceEntry.openStream, {
            aiConsent: AI_CONSENT_VERSION,
            captureId,
            dictate,
        });
        if (!takeId || !threadId) {
            throw new Error("Expected an admitted take");
        }
        const text = { ...TEXT_ARGS, dictate, takeId, threadId };
        const clip = { ...BASE_ARGS, aiConsent: AI_CONSENT_VERSION, audio: CLIP, language: "en-US", takeId, threadId };
        const preview = (transcript = text.transcript) =>
            asUser.action(api.voiceEntry.previewText, { ...text, transcript });
        const final = (transcript = text.transcript) =>
            asUser.action(api.voiceEntry.speakText, { ...text, transcript });
        const turns = () => asUser.query(api.voiceEntry.turns, { threadId });
        return { asUser, clip, final, other, preview, remaining, t, takeId, text, threadId, turns };
    }

    it("keeps punctuation inside amounts and times when comparing words", () => {
        expect(sameWords("1.200", "1,200")).toBeFalsy();
        expect(sameWords("14:50", "1450")).toBeFalsy();
        expect(sameWords("  Café。  HOY！", "café hoy")).toBeTruthy();
    });

    it("reuses the preview despite casing, pauses and sentence punctuation", async () => {
        stubModel(answers(MODEL_ANSWER), fails());
        const { final, preview, turns } = await take();
        await expect(preview("   ")).resolves.toMatchObject({ status: "unclear" });
        await preview("Twelve fifty. At Starbucks!");
        await expect(turns()).resolves.toMatchObject([{ provisional: true, proposed: { draft: { amount: 12.5 } } }]);
        await expect(preview()).resolves.toMatchObject({ order: 0, status: "ok" });
        await expect(final()).resolves.toMatchObject({ order: 0, status: "ok" });
        await expect(turns()).resolves.toMatchObject([
            { provisional: false, said: TEXT_ARGS.transcript, proposed: { draft: { amount: 12.5 } } },
        ]);
    });

    it("reads the sentence again when midnight passes between the preview and the commit", async () => {
        stubModel(answers({ ...MODEL_ANSWER, amount: 11 }), answers({ ...MODEL_ANSWER, amount: 12.5 }));
        const { asUser, final, preview, takeId, threadId, turns } = await take();
        await preview();
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, takeId, threadId, today: "2026-09-04" })
        ).resolves.toMatchObject({ order: 0, status: "ok" });
        await expect(turns()).resolves.toMatchObject([{ proposed: { draft: { amount: 12.5 } } }]);
        await expect(final()).resolves.toMatchObject({ status: "invalid" });
    });

    it("publishes a normalized partial while the model is still answering, then clears it", async () => {
        const blocked = gate();
        const { adapter, model } = fakeModel([answers({ ...MODEL_ANSWER, accountName: "amex" })]);
        Object.assign(adapter, { supportsCombinedToolsAndSchema: () => true });
        const stream = adapter.chatStream.bind(adapter);
        vi.spyOn(adapter, "chatStream").mockImplementation(async function* holdCompletion(options) {
            for await (const chunk of stream(options)) {
                if (chunk.type === "TEXT_MESSAGE_END") {
                    await blocked.wait;
                }
                yield chunk;
            }
        });
        vi.mocked(resolveTextModel).mockReturnValue(Effect.succeed(Option.some(model)));
        const { preview, turns } = await take();
        const pending = preview();
        try {
            await vi.waitFor(async () => {
                await expect(turns()).resolves.toMatchObject([
                    {
                        partial: { draft: { accountName: "Amex", amount: 12.5, merchant: "Starbucks" } },
                        proposed: null,
                        provisional: true,
                    },
                ]);
            });
        } finally {
            blocked.release();
            await pending;
        }
        const [finished] = await turns();
        expect(finished?.partial).toBeUndefined();
        expect(finished?.proposed?.draft).toMatchObject({ amount: 12.5 });
    });

    it("a late preview cannot replace the corrected amount or resurrect a partial", async () => {
        const started = gate();
        const blocked = gate();
        stubModel(
            async () => {
                started.release();
                await blocked.wait;
                return answers(MODEL_ANSWER);
            },
            answers({ ...MODEL_ANSWER, amount: 15 })
        );
        const { final, preview, turns } = await take();
        const pending = preview();
        await started.wait;
        const committed = await final("fifteen at Starbucks");
        blocked.release();
        await pending;
        expect(committed).toMatchObject({ order: 0, status: "ok" });
        const rows = await turns();
        expect(rows).toMatchObject([{ proposed: { draft: { amount: 15 } }, provisional: false }]);
        expect(rows[0]?.partial).toBeUndefined();
    });

    it.each([
        {
            again: answers(MODEL_ANSWER),
            name: "drafts the final words",
            row: { proposed: { draft: { amount: 12.5 } } },
        },
        { again: fails(), name: "reports a second failure", row: { failed: true, proposed: null } },
    ])("a reused preview that fails is read once more and $name", async ({ again, row }) => {
        const started = gate();
        const blocked = gate();
        stubModel(async () => {
            started.release();
            await blocked.wait;
            return fails();
        }, again);
        const { final, preview, turns } = await take();
        const pending = preview();
        await started.wait;
        const committed = await final();
        blocked.release();
        await pending;
        expect(committed).toMatchObject({ order: 0, status: "ok" });
        await expect(turns()).resolves.toMatchObject([{ ...row, provisional: false }]);
    });

    it("retries a failed preview on commit even if the words match", async () => {
        stubModel(fails(), answers(MODEL_ANSWER));
        const { final, preview, turns } = await take();
        await expect(preview()).resolves.toMatchObject({ status: "providerError" });
        await expect(final()).resolves.toMatchObject({ order: 0, status: "ok" });
        const [turn] = await turns();
        expect(turn?.failed).toBeUndefined();
        expect(turn?.proposed?.draft).toMatchObject({ amount: 12.5 });
    });

    it("limits a take to four distinct previews but still parses its final words", async () => {
        stubModel(answers(MODEL_ANSWER));
        const { final, preview, turns } = await take();
        for (const words of ["a", "A.", "b", "c", "d"]) {
            await expect(preview(words)).resolves.toMatchObject({ order: 0, status: "ok" });
        }
        await expect(preview("e")).resolves.toMatchObject({ status: "invalid" });
        await expect(final()).resolves.toMatchObject({ order: 0, status: "ok" });
        await expect(turns()).resolves.toMatchObject([{ provisional: false, said: TEXT_ARGS.transcript }]);
    });

    it("rejects a different thread, another caller and a spent credit before preview or transcription", async () => {
        stubModel(answers(MODEL_ANSWER));
        const { asUser, clip, final, other, t, text } = await take();
        const stranger = authenticatedAs(t, await seedAuthUser(t));
        const refused = async (caller: typeof asUser, threadId: string) => {
            await expect(caller.action(api.voiceEntry.previewText, { ...text, threadId })).resolves.toMatchObject({
                status: "invalid",
            });
            await expect(caller.action(api.voiceEntry.speak, { ...clip, threadId })).resolves.toMatchObject({
                status: "invalid",
            });
        };
        await refused(asUser, other);
        await refused(stranger, text.threadId);
        await expect(final()).resolves.toMatchObject({ status: "ok" });
        await refused(asUser, text.threadId);
    });

    it("does not transcribe twice after the provider fails on a fallback clip", async () => {
        const { asUser, clip, preview } = await take();
        vi.stubGlobal("fetch", async () => new Response("down", { status: 401 }));
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "providerError" });
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "invalid" });
        await expect(preview()).resolves.toMatchObject({ status: "invalid" });
    });

    it("never spends a newer credit in place of an expired take", async () => {
        const { asUser, clip, final, preview, threadId } = await take();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.advanceTimersByTime(THREAD_TTL_MS + 1);
        await expect(preview()).resolves.toMatchObject({ status: "invalid" });
        await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
        await expect(final()).resolves.toMatchObject({ status: "invalid" });
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "invalid" });
    });

    it("counts a batch once across previews, the committed stream, a retry and another clip", async () => {
        stubModel(answers(MODEL_ANSWER));
        const captureId = "one-dictation";
        const { asUser, final, preview, remaining, threadId } = await take(captureId, true);
        await preview();
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
        await final();
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
        const clip = { ...BASE_ARGS, aiConsent: AI_CONSENT_VERSION, audio: CLIP, captureId, dictate: true, threadId };
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "ok" });
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "ok" });
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
        const limits = await asUser.query(api.limits.mine, {});
        expect(limits?.voiceEntry.value).toBeLessThan(8);
    });

    it("releases a final turn with no usable draft, including a model failure", async () => {
        for (const answer of [fails(), answers({ ...MODEL_ANSWER, found: false })]) {
            stubModel(answer);
            const { final, remaining, t } = await take();
            await final();
            await expect(remaining()).resolves.toBe(FREE_CAPTURES);
            await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
        }
    });

    it("a clip without a take still counts a capture and produces a draft", async () => {
        stubProviders();
        stubModel(answers(MODEL_ANSWER));
        const { asUser, remaining, threadId } = await signedIn();
        const result = await asUser.action(api.voiceEntry.speak, {
            ...BASE_ARGS,
            aiConsent: AI_CONSENT_VERSION,
            audio: CLIP,
            threadId,
        });
        expect(result).toMatchObject({ order: 0, status: "ok", transcript: TEXT_ARGS.transcript });
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
    });

    it("a broken stream uses its original capture and preview exactly once for the clip", async () => {
        stubModel(answers(MODEL_ANSWER), fails());
        const { asUser, clip, preview, remaining, turns } = await take();
        await preview();
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ order: 0, status: "ok" });
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
        await expect(turns()).resolves.toMatchObject([{ provisional: false, proposed: { draft: { amount: 12.5 } } }]);
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "invalid" });
    });

    it("a provisional draft is invisible to old clients and never supplies a correction", async () => {
        const requests = stubModel(
            answers(MODEL_ANSWER),
            answers({ ...MODEL_ANSWER, correction: true, fields: ["amount"] })
        );
        const { asUser, preview, text, threadId, turns } = await take();
        await preview();
        await expect(
            asUser.query(api.voiceEntry.listTurns, { paginationOpts: { cursor: null, numItems: 10 }, threadId })
        ).resolves.toMatchObject({ page: [] });
        const { takeId } = await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
        if (!takeId) {
            throw new Error("Expected a second take");
        }
        await asUser.action(api.voiceEntry.speakText, { ...text, takeId, transcript: "no, fifteen" });
        expect(requests[1]?.messages).toHaveLength(1);
        expect((await turns())[1]?.proposed?.draft).toBeNull();
    });

    it("speakText refuses a thread that no openStream admitted", async () => {
        stubProviders();
        const { asUser, threadId } = await signedIn();
        await expect(asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId })).resolves.toMatchObject({
            order: null,
            status: "invalid",
        });
    });

    it("one openStream pays for exactly one speakText, and the token request carries the key", async () => {
        const scribeCalls = stubProviders();
        const { asUser, threadId } = await signedIn();
        await expect(
            asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId })
        ).resolves.toStrictEqual({
            session: { kind: "elevenlabs", model: "scribe_v3_live", token: "sut_test" },
            status: "ok",
            takeId: expect.any(String),
            threadId,
            token: "sut_test",
        });
        expect(scribeCalls).toStrictEqual(["test-elevenlabs-key"]);

        const first = await asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId });
        expect(first.status).not.toBe("invalid");
        await expect(asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId })).resolves.toMatchObject({
            status: "invalid",
        });
    });

    it("a fresh credit still pays on a thread holding twenty stale ones", async () => {
        stubProviders();
        const { asUser, t, threadId } = await signedIn();
        vi.useFakeTimers({ toFake: ["Date"] });
        await t.run(async (ctx) => {
            for (let credit = 0; credit < 20; credit += 1) {
                await ctx.db.insert("voiceStreamCredits", { threadId });
            }
        });
        vi.advanceTimersByTime(THREAD_TTL_MS + 1);
        await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
        const spoken = await asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId });
        vi.useRealTimers();
        expect(spoken.status).not.toBe("invalid");
    });

    it("an empty transcript is unclear and keeps the credit", async () => {
        stubProviders();
        const { asUser, t, threadId } = await signedIn();
        await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId, transcript: "   " })
        ).resolves.toMatchObject({ status: "unclear" });
        await expect(t.run((ctx) => ctx.db.query("voiceStreamCredits").collect())).resolves.toHaveLength(1);
        await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
        stubModel(answers(MODEL_ANSWER));
        await expect(asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId })).resolves.toMatchObject({
            status: "ok",
        });
        await expect(asUser.query(api.limits.mine, {})).resolves.toMatchObject({ automaticEntries: { used: 1 } });
    });

    it("an over-long transcript is invalid", async () => {
        stubProviders();
        const { asUser, t, threadId } = await signedIn();
        await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId, transcript: "a".repeat(1001) })
        ).resolves.toMatchObject({ status: "invalid" });
        await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
    });

    it("a spent allowance leaves no new thread or credit and asks the provider for no token", async () => {
        const tokens = stubProviders();
        const { asUser, key, t } = await signedIn();
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURE_CONFIG.rate,
                key,
            })
        );
        await expect(
            asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION })
        ).resolves.toStrictEqual({ session: null, status: "notEntitled", token: null });
        expect(tokens).toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("voiceThreads").collect())).resolves.toHaveLength(1);
        await expect(t.run((ctx) => ctx.db.query("voiceStreamCredits").collect())).resolves.toHaveLength(0);
    });

    it("rolls back the free capture when global admission fails", async () => {
        stubProviders();
        const { asUser, remaining, t, threadId } = await signedIn();
        const before = await remaining();
        vi.spyOn(rateLimiter, "limit").mockResolvedValueOnce({ ok: false, retryAfter: 1000 });
        await expect(
            asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId })
        ).resolves.toMatchObject({ session: null, status: "rateLimited", token: null });
        await expect(remaining()).resolves.toBe(before);
        await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.query("voiceStreamCredits").collect())).resolves.toHaveLength(0);
    });

    it("does not fetch a token before consent or sign-in", async () => {
        const tokens = stubProviders();
        const { asUser, t } = await signedIn();
        await expect(asUser.action(api.voiceEntry.openStream, {})).resolves.toMatchObject({ status: "notConfigured" });
        await expect(t.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION })).resolves.toMatchObject({
            status: "unauthenticated",
        });
        expect(tokens).toHaveLength(0);
    });

    it("returns the monthly slot on token failure and reserves it again for a successful fallback", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("no", { status: 401 }))
        );
        const { asUser, remaining, t, threadId } = await signedIn();
        const opened = await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
        expect(opened).toStrictEqual({
            session: null,
            status: "providerError",
            takeId: expect.any(String),
            threadId,
            token: null,
        });
        await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
        stubProviders();
        stubModel(answers(MODEL_ANSWER));
        const clip = {
            ...BASE_ARGS,
            aiConsent: AI_CONSENT_VERSION,
            audio: CLIP,
            takeId: opened.takeId ?? "",
            threadId,
        };
        await expect(asUser.action(api.voiceEntry.speak, clip)).resolves.toMatchObject({ status: "ok" });
        await expect(remaining()).resolves.toBe(FREE_CAPTURES - 1);
    });

    it("a provider without realtime answers clip, counting nothing and granting no credit", async () => {
        const scribeCalls = stubProviders();
        const { asUser, key, t, threadId } = await signedIn();
        vi.stubEnv("STT_PROVIDER", "groq");
        vi.stubEnv("GROQ_API_KEY", "test-groq-key");
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURE_CONFIG.rate,
                key,
            })
        );
        await expect(
            asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId })
        ).resolves.toStrictEqual({ session: { kind: "clip" }, status: "ok", takeId: null, threadId, token: null });
        expect(scribeCalls).toHaveLength(0);
        await expect(asUser.action(api.voiceEntry.speakText, { ...TEXT_ARGS, threadId })).resolves.toMatchObject({
            status: "invalid",
        });
    });
});

describe("a named capture", () => {
    const TYPED_ARGS = {
        accounts: BASE_ARGS.accounts,
        aiConsent: AI_CONSENT_VERSION,
        categoryTree: BASE_ARGS.categoryTree,
        currency: "USD",
        language: "en-US",
        today: "2026-09-03",
        transcript: "twelve fifty at Starbucks",
    };
    const captureId = "capture-1";

    async function signedIn() {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = harness();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const tokenIdentifier = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        if (!tokenIdentifier) {
            throw new Error("Expected an authenticated identity");
        }
        const captures = async () => {
            const limits = await asUser.query(api.limits.mine, {});
            if (!limits) {
                throw new Error("Missing allowance");
            }
            return limits.captures.value;
        };
        return { asUser, captures, t, threadId, tokenIdentifier };
    }

    it("counts once across the stream, a retry and a fresh thread, and again for the next request", async () => {
        const { asUser, captures, threadId } = await signedIn();
        const before = await captures();
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ token: "sut_test" }))
        );
        const opened = await asUser.action(api.voiceEntry.openStream, {
            aiConsent: AI_CONSENT_VERSION,
            captureId,
            threadId,
        });
        const takeId = opened.takeId ?? "";
        await expect(captures()).resolves.toBe(before);

        stubModel(answers(MODEL_ANSWER), answers(MODEL_ANSWER), answers(MODEL_ANSWER));
        const spoken = { ...TYPED_ARGS, captureId };
        await expect(asUser.action(api.voiceEntry.speakText, { ...spoken, takeId, threadId })).resolves.toMatchObject({
            order: 0,
            status: "ok",
        });
        // The phone sends the words again without the take, since a lost answer may have spent its credit.
        const again = await asUser.mutation(api.voiceEntry.startThread, {});
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...spoken, threadId: again.threadId ?? "" })
        ).resolves.toMatchObject({ status: "ok" });
        await expect(captures()).resolves.toBe(before - 1);

        await asUser.action(api.voiceEntry.speakText, { ...spoken, captureId: "capture-2", threadId });
        await expect(captures()).resolves.toBe(before - 2);
    });

    it("charges one entry when typed words land while a stream and a second take share the request", async () => {
        const { asUser, captures, threadId } = await signedIn();
        const open = () => asUser.mutation(internal.voiceEntry.admitStream, { captureId, realtime: true, threadId });
        const words = { ...TYPED_ARGS, captureId, threadId };
        stubModel(answers(MODEL_ANSWER), answers(MODEL_ANSWER), answers(MODEL_ANSWER));
        const first = await open();
        if (first.status !== "ok" || !first.takeId) {
            throw new Error("Missing first take");
        }
        await expect(asUser.action(api.voiceEntry.speakText, words)).resolves.toMatchObject({ status: "ok" });
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...words, takeId: first.takeId })
        ).resolves.toMatchObject({ status: "ok" });
        const second = await open();
        if (second.status !== "ok" || !second.takeId) {
            throw new Error("Missing second take");
        }
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...words, takeId: second.takeId, transcript: "actually fifteen" })
        ).resolves.toMatchObject({ status: "ok" });
        await expect(captures()).resolves.toBe(FREE_CAPTURES - 1);
    });

    it("reserves again after a failed take and cannot borrow the last slot from a different request", async () => {
        const { asUser, captures, t, threadId, tokenIdentifier } = await signedIn();
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURES - 1,
                key: tokenIdentifier,
            })
        );
        stubModel(fails(), answers(MODEL_ANSWER));
        const words = { ...TYPED_ARGS, captureId, threadId };
        const open = await asUser.mutation(internal.voiceEntry.admitStream, { captureId, realtime: true, threadId });
        if (open.status !== "ok" || !open.takeId) {
            throw new Error("Missing take");
        }
        await expect(asUser.action(api.voiceEntry.speakText, { ...words, takeId: open.takeId })).resolves.toMatchObject(
            { status: "providerError" }
        );
        await expect(captures()).resolves.toBe(1);
        await expect(asUser.mutation(internal.receiptScan.admit, { attemptId: "other" })).resolves.toBe("ok");
        await expect(asUser.action(api.voiceEntry.speakText, words)).resolves.toMatchObject({ status: "notEntitled" });
        await asUser.mutation(internal.limits.settle, { attemptId: "other", confirmed: false });
        await expect(asUser.action(api.voiceEntry.speakText, words)).resolves.toMatchObject({ status: "ok" });
        await expect(captures()).resolves.toBe(0);
    });

    it("shares the last entry across Dictate previews and every Say more after the first draft", async () => {
        vi.stubEnv("VOICE_ENTRY_CAPACITY", "30");
        const { asUser, captures, t, threadId, tokenIdentifier } = await signedIn();
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURES - 1,
                key: tokenIdentifier,
            })
        );
        const open = () =>
            asUser.mutation(internal.voiceEntry.admitStream, { captureId, dictate: true, realtime: true, threadId });
        stubModel(...Array.from({ length: MAX_DICTATION_TAKES + MAX_DICTATION_PREVIEWS }, () => answers(MODEL_ANSWER)));
        for (let i = 0; i < MAX_DICTATION_TAKES; i += 1) {
            const opened = await open();
            if (opened.status !== "ok" || !opened.takeId) {
                throw new Error("Missing dictation take");
            }
            const words = { ...TYPED_ARGS, dictate: true, takeId: opened.takeId, threadId };
            if (i < MAX_DICTATION_PREVIEWS) {
                await expect(
                    asUser.action(api.voiceEntry.previewText, { ...words, transcript: "coffee" })
                ).resolves.toMatchObject({ status: "ok" });
            } else if (i === MAX_DICTATION_PREVIEWS) {
                await expect(asUser.action(api.voiceEntry.previewText, words)).resolves.toMatchObject({
                    status: "invalid",
                });
            }
            await expect(asUser.action(api.voiceEntry.speakText, { ...words, captureId })).resolves.toMatchObject({
                status: "ok",
            });
            await expect(captures()).resolves.toBe(0);
        }
        await expect(open()).resolves.toMatchObject({ status: "rateLimited" });
        await expect(t.run(({ db }) => db.query("captureOperations").collect())).resolves.toHaveLength(1);
    });

    it("refuses excess dictation takes and retries instead of using another free capture", async () => {
        vi.stubEnv("VOICE_ENTRY_CAPACITY", "30");
        const { asUser, captures } = await signedIn();
        const before = await captures();
        const admit = () =>
            asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId, dictate: true });
        for (let i = 0; i < MAX_DICTATION_TAKES; i += 1) {
            await expect(admit()).resolves.toBe("ok");
        }
        await expect(admit()).resolves.toBe("rateLimited");
        await expect(
            asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId })
        ).resolves.toBe("rateLimited");
        await expect(captures()).resolves.toBe(before);
    });

    it("applies the hourly voice bucket to Say more even on an existing capture", async () => {
        vi.stubEnv("VOICE_ENTRY_CAPACITY", "1");
        const { asUser } = await signedIn();
        const admit = () =>
            asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId, dictate: true });
        await expect(admit()).resolves.toBe("ok");
        await expect(admit()).resolves.toBe("rateLimited");
    });

    it("counts a reused name again once it has carried more than one request's worth", async () => {
        const { asUser, captures } = await signedIn();
        const before = await captures();
        const send = async () => {
            const attemptId = crypto.randomUUID();
            await asUser.mutation(internal.voiceEntry.admit, { attemptId, captureId });
            await asUser.mutation(internal.limits.settle, { attemptId, confirmed: true });
        };
        await send();
        for (let use = 0; use < 6; use += 1) {
            await send();
        }
        await expect(captures()).resolves.toBe(before - 1);
        await send();
        await expect(captures()).resolves.toBe(before - 2);
    });

    it("does not let someone reuse another person's capture", async () => {
        const { asUser, t } = await signedIn();
        await asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId });
        const stranger = authenticatedAs(t, await seedAuthUser(t, { email: "other@example.com" }));
        await stranger.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId });
        await expect(t.run((ctx) => ctx.db.query("voiceCaptures").collect())).resolves.toHaveLength(2);
    });

    it("spends one burst when the stream and typed words arrive together", async () => {
        vi.stubEnv("VOICE_ENTRY_CAPACITY", "1");
        const { asUser } = await signedIn();
        const admit = () => asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId });
        await expect(Promise.all([admit(), admit()])).resolves.toStrictEqual(["ok", "ok"]);
        await expect(
            asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId: "capture-2" })
        ).resolves.toBe("rateLimited");
    });

    it("keeps a capture counted afresh when the first one expires", async () => {
        const { asUser, t } = await signedIn();
        const captures = () => t.run((ctx) => ctx.db.query("voiceCaptures").collect());
        const admit = () => asUser.mutation(internal.voiceEntry.admit, { attemptId: crypto.randomUUID(), captureId });
        await admit();
        const [first] = await captures();
        for (let use = 0; use < 7; use += 1) {
            await admit();
        }
        if (first === undefined) {
            throw new Error("Expected a counted capture");
        }
        await t.mutation(internal.voiceEntry.expireCapture, { captureId: first._id });
        await expect(captures()).resolves.toMatchObject([{ captureId, reuses: 0 }]);
    });

    it("counts no capture for a stranger's thread, empty text or an over-long transcript", async () => {
        const { asUser, captures, t, threadId } = await signedIn();
        const stranger = authenticatedAs(t, await seedAuthUser(t, { email: "other@example.com" }));
        const before = await captures();
        await expect(
            stranger.action(api.voiceEntry.speakText, { ...TYPED_ARGS, captureId, threadId })
        ).resolves.toMatchObject({
            status: "invalid",
        });
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...TYPED_ARGS, captureId, threadId, transcript: "   " })
        ).resolves.toMatchObject({ status: "unclear" });
        await expect(
            asUser.action(api.voiceEntry.speakText, {
                ...TYPED_ARGS,
                captureId,
                threadId,
                transcript: "a".repeat(1001),
            })
        ).resolves.toMatchObject({ status: "invalid" });
        await expect(captures()).resolves.toBe(before);
    });

    it("refuses a spent free capture pool without counting another", async () => {
        const { asUser, t, threadId, tokenIdentifier } = await signedIn();
        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURE_CONFIG.rate,
                key: tokenIdentifier,
            })
        );
        await expect(
            asUser.action(api.voiceEntry.speakText, { ...TYPED_ARGS, captureId, threadId })
        ).resolves.toMatchObject({
            status: "notEntitled",
        });
    });
});

describe("a voice turn", () => {
    const TURN_ARGS = {
        accounts: [...BASE_ARGS.accounts, "Ahorros privados"],
        aiConsent: AI_CONSENT_VERSION,
        categoryTree: BASE_ARGS.categoryTree,
        currency: "USD",
        language: "en-US",
        today: "2026-09-03",
    };

    async function speaking() {
        vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ token: "sut_test" }))
        );
        const t = harness();
        const asUser = authenticatedAs(t, await seedAuthUser(t));
        const { threadId } = await asUser.mutation(api.voiceEntry.startThread, {});
        if (threadId === null) {
            throw new Error("Expected a thread for a signed-in caller");
        }
        const say = async (transcript: string) => {
            await asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId });
            return asUser.action(api.voiceEntry.speakText, { ...TURN_ARGS, threadId, transcript });
        };
        return { asUser, say, t, threadId };
    }

    it("corrects the answer the phone names, not an abandoned request that landed after it", async () => {
        const requests = stubModel(answers(MODEL_ANSWER), answers(MODEL_ANSWER), answers(MODEL_ANSWER));
        const { asUser, say, threadId } = await speaking();
        await say("twelve fifty at Starbucks");
        await say("ten for an abandoned lunch");
        await asUser.action(api.voiceEntry.speakText, {
            ...TURN_ARGS,
            after: 0,
            captureId: "capture-1",
            threadId,
            transcript: "actually fifteen",
        });
        const sent = JSON.stringify(requests[2]);
        expect(sent).toContain("twelve fifty at Starbucks");
        expect(sent).not.toContain("abandoned lunch");
    });

    it("corrects the card still on the phone after a question, not a newer request that was abandoned", async () => {
        const requests = stubModel(answers(MODEL_ANSWER), answers(MODEL_ANSWER), answers(MODEL_ANSWER));
        const { asUser, say, threadId } = await speaking();
        await say("twelve fifty at Starbucks");
        await say("ten for an abandoned lunch");
        await asUser.action(api.voiceEntry.speakText, {
            ...TURN_ARGS,
            after: 1,
            captureId: "capture-1",
            card: 0,
            threadId,
            transcript: "actually fifteen",
        });
        const sent = JSON.stringify(requests[2]);
        expect(sent).toContain("twelve fifty at Starbucks");
        expect(sent).not.toContain("abandoned lunch");
    });

    it("replays the normalized draft after noise and applies only the spoken correction across languages", async () => {
        const requests = stubModel(
            answers({
                ...MODEL_ANSWER,
                accountName: "amex",
                currency: "eur",
                domain: "https://www.starbucks.com/order",
                fields: [...MODEL_ANSWER.fields, "currency", "recurrence"],
                recurrence: { every: 1, unit: "month" },
            }),
            answers({
                accountName: null,
                amount: null,
                categoryName: null,
                correction: false,
                currency: null,
                date: null,
                details: null,
                domain: null,
                fields: [],
                found: false,
                kind: null,
                merchant: null,
                quotes: [],
                recurrence: null,
                toAccountName: null,
            }),
            answers({
                ...MODEL_ANSWER,
                amount: 15,
                correction: true,
                date: null,
                fields: ["amount"],
                kind: null,
                merchant: "Wrong merchant",
                quotes: [{ field: "amount", text: "quince" }],
            })
        );
        const { asUser, say, threadId } = await speaking();
        const first = "Twelve fifty euros at Starbucks monthly on Amex starting yesterday";
        await say(first);
        await expect(say("hello")).resolves.toMatchObject({ order: 1, status: "ok" });
        await expect(say("No, eran quince")).resolves.toMatchObject({ order: 2, status: "ok" });

        expect(requests[2]?.messages.map(({ role }) => role)).toStrictEqual(["user", "assistant", "user"]);
        expect(requests[2]?.messages[0]?.content).toBe(JSON.stringify({ transcript: first }));
        expect(requests[2]?.messages[1]?.content).toContain('"domain":"starbucks.com"');
        expect(requests[2]?.messages[1]?.content).not.toContain("/order");
        const [original, noise, corrected] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(original?.proposed?.draft).toMatchObject({
            accountName: "Amex",
            currency: "EUR",
            date: "2026-09-02",
            domain: "starbucks.com",
            merchant: "Starbucks",
            recurrence: { every: 1, unit: "month" },
        });
        expect(noise?.proposed).toStrictEqual({ draft: null, quotes: [] });
        expect(corrected?.proposed).toStrictEqual({
            changed: ["amount"],
            draft: { ...original?.proposed?.draft, amount: 15 },
            quotes: [{ field: "amount", text: "quince" }],
        });
    });

    it("completes a purchase described in the previous turn when the amount arrives alone", async () => {
        const missing = {
            ...MODEL_ANSWER,
            accountName: null,
            amount: null,
            categoryName: null,
            date: null,
            details: null,
            domain: null,
            fields: [],
            found: false,
            kind: null,
            merchant: null,
            miss: "amount" as const,
            quotes: [],
            recurrence: null,
            toAccountName: null,
        };
        stubModel(answers(missing), (call) =>
            answers(
                JSON.stringify(call.request.messages).includes("gasté en Farmatodo")
                    ? {
                          ...MODEL_ANSWER,
                          amount: 15,
                          categoryName: "Groceries",
                          date: null,
                          fields: ["amount", "categoryName", "merchant"],
                          merchant: "Farmatodo",
                          miss: null,
                      }
                    : missing
            )
        );
        const { asUser, say, threadId } = await speaking();
        await expect(say("gasté en Farmatodo")).resolves.toMatchObject({ status: "ok" });
        await expect(say("fueron 15")).resolves.toMatchObject({ status: "ok" });
        const [first, second] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(first?.proposed).toMatchObject({ draft: null, miss: "amount" });
        expect(second?.proposed?.draft).toMatchObject({ amount: 15, merchant: "Farmatodo", categoryName: "Groceries" });
    });

    it("never replays an off-topic transcript into the next turn", async () => {
        const offTopic = {
            ...MODEL_ANSWER,
            accountName: null,
            amount: null,
            categoryName: null,
            date: null,
            details: null,
            domain: null,
            fields: [],
            found: false,
            kind: null,
            merchant: null,
            miss: "offTopic" as const,
            quotes: [],
            recurrence: null,
            toAccountName: null,
        };
        const requests = stubModel(answers(offTopic), answers(MODEL_ANSWER));
        const { say, threadId, asUser } = await speaking();
        await say("cuéntame un chiste");
        await say("twelve fifty at Starbucks");
        expect(requests[1]?.messages).toHaveLength(1);
        expect(JSON.stringify(requests[1]?.messages)).not.toContain("chiste");
        const [first, second] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(first?.proposed).toMatchObject({ draft: null, miss: "offTopic" });
        expect(second?.proposed?.draft).toMatchObject({ amount: 12.5 });
    });

    it("discards copied fields when a new purchase follows a recurring foreign payment", async () => {
        const subscription = {
            ...MODEL_ANSWER,
            currency: "EUR",
            details: "Plan familiar",
            fields: [...MODEL_ANSWER.fields, "currency", "details", "recurrence"],
            recurrence: { every: 1, unit: "month" },
        };
        stubModel(
            answers(subscription),
            answers({ ...subscription, amount: 7, fields: ["amount", "merchant"], merchant: "Bus", domain: null })
        );
        const { asUser, say, threadId } = await speaking();
        await say("Ayer doce cincuenta euros al mes en Starbucks con Amex por el plan familiar");
        await say("También pagué siete por el bus");
        const [, next] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(next?.proposed?.draft).toMatchObject({
            accountName: null,
            amount: 7,
            categoryName: null,
            currency: null,
            date: BASE_ARGS.today,
            details: null,
            domain: null,
            merchant: "Bus",
            recurrence: null,
        });
    });

    it("rejects an unresolved denomination without losing the last transfer or swapping its accounts", async () => {
        stubModel(
            answers({
                ...MODEL_ANSWER,
                accountName: "Checking",
                currency: "EUR",
                fields: ["accountName", "amount", "currency", "kind", "toAccountName"],
                kind: "transfer",
                toAccountName: "Amex",
            }),
            answers({ ...MODEL_ANSWER, correction: true, currency: "RMB", fields: ["currency"] }),
            answers({ ...MODEL_ANSWER, amount: 50, correction: true, fields: ["amount"] })
        );
        const { asUser, say, threadId } = await speaking();
        await say("Move twelve fifty euros from Checking to Amex");
        await say("Actually in RMB");
        await say("Non, cinquante");
        const [, unresolved, corrected] = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(unresolved?.proposed).toStrictEqual({ draft: null, quotes: [] });
        expect(corrected?.proposed?.draft).toMatchObject({
            amount: 50,
            currency: "EUR",
            fromAccountName: "Checking",
            kind: "transfer",
            toAccountName: "Amex",
        });
    });

    it("does not revive an old payment when a correction has no recent valid draft", async () => {
        const requests = stubModel(
            answers(MODEL_ANSWER),
            answers({ ...MODEL_ANSWER, correction: true, fields: ["date"] })
        );
        const { asUser, say, threadId, t } = await speaking();
        await say("Twelve fifty at Starbucks");
        await sayInto(t, threadId, "unanswered", CONTEXT_TURNS);
        await say("Non, c’était hier");
        expect(requests[1]?.messages).toHaveLength(1);
        const turns = await asUser.query(api.voiceEntry.turns, { threadId });
        expect(turns.at(-1)?.proposed?.draft).toBeNull();
    });

    it("a failed model call is providerError, and its sentence never reaches the next turn as context", async () => {
        const requests = stubModel(fails("overloaded"), answers(MODEL_ANSWER));
        const { asUser, say, threadId } = await speaking();

        await expect(say("twelve fifty at Starbucks")).resolves.toMatchObject({ status: "providerError" });
        await expect(asUser.query(api.voiceEntry.turns, { threadId })).resolves.toMatchObject([{ proposed: null }]);
        await say("twelve fifty at Starbucks");
        const messages = requests[1]?.messages;
        expect(messages).toHaveLength(1);
        const content = messages?.[0]?.content;
        expect(typeof content === "string" && JSON.parse(content)).toMatchObject({
            accounts: TURN_ARGS.accounts,
            categoryTree: BASE_ARGS.categoryTree,
            transcript: "twelve fifty at Starbucks",
        });
        expect(JSON.stringify(requests[1]?.systemPrompts)).not.toContain("Groceries");
        expect(JSON.stringify(requests[1]?.systemPrompts)).not.toContain("Ahorros privados");
    });

    it("listTurns still answers a pre-#647 build in the agent's UIMessage shape, with empty streams", async () => {
        stubModel(answers(MODEL_ANSWER));
        const { asUser, say, threadId } = await speaking();
        await say("twelve fifty at Starbucks");
        const paginationOpts = { cursor: null, numItems: 10 };

        const listed = await asUser.query(api.voiceEntry.listTurns, {
            paginationOpts,
            streamArgs: { kind: "list", startOrder: 0 },
            threadId,
        });
        expect(listed.streams).toStrictEqual({ kind: "list", messages: [] });
        expect(listed.page).toMatchObject([
            { order: 0, role: "user", stepOrder: 0, text: "twelve fifty at Starbucks" },
            {
                order: 0,
                parts: [
                    {
                        output: { draft: { amount: 12.5, merchant: "Starbucks" } },
                        state: "output-available",
                        type: `tool-${PROPOSE_DRAFT_TOOL}`,
                    },
                ],
                role: "assistant",
                stepOrder: 1,
            },
        ]);
        await expect(
            asUser.query(api.voiceEntry.listTurns, {
                paginationOpts,
                streamArgs: { cursors: [], kind: "deltas" },
                threadId,
            })
        ).resolves.toMatchObject({ streams: { deltas: [], kind: "deltas" } });
    });

    it("an agent thread id from before the move is invalid, so the old build opens a fresh thread", async () => {
        const { asUser } = await speaking();
        const agentThreadId = "m57abc123def456ghi789jkl0mn1pq2r";
        await expect(
            asUser.action(api.voiceEntry.openStream, { aiConsent: AI_CONSENT_VERSION, threadId: agentThreadId })
        ).resolves.toMatchObject({ status: "invalid" });
        await expect(
            asUser.action(api.voiceEntry.speak, { ...TURN_ARGS, audio: CLIP, threadId: agentThreadId })
        ).resolves.toMatchObject({ status: "invalid" });
    });
});
