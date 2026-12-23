/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vite-plus/test";

import { api, components, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, grantPro, seedAuthUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

function payload(init: RequestInit): unknown {
    const body = init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : String(init.body);
    return JSON.parse(body);
}

const optOut = (identifier: string, at: number) => ({ identifier, updated_at: new Date(at).toISOString() });

async function setup() {
    vi.useFakeTimers();
    vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
    vi.stubEnv("POSTHOG_MESSAGING_KEY", "test-messaging");
    const writes: unknown[] = [];
    const reads: URL[] = [];
    const upstream = {
        pages: [] as ReturnType<typeof optOut>[][],
        readStatus: 200,
        readGate: Promise.resolve(),
        preferenceStatus: 200,
        captureStatus: 200,
        captureGate: Promise.resolve(),
    };
    vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/messaging_preferences/opt_outs/")) {
            reads.push(url);
            await upstream.readGate;
            const page = Number(url.searchParams.get("page"));
            return Response.json(
                {
                    results: upstream.pages[page - 1] ?? [],
                    next: page < upstream.pages.length ? "https://elsewhere.invalid/page" : null,
                },
                { status: upstream.readStatus }
            );
        }
        const body = payload(init);
        if (url.pathname.endsWith("/messaging/preferences/")) {
            writes.push(body);
            return Response.json(body, { status: upstream.preferenceStatus });
        }
        writes.push(body);
        await upstream.captureGate;
        return Response.json({}, { status: upstream.captureStatus });
    });
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    mcpTest.register(t);
    const owner = await seedAuthUser(t);
    const { userId, email } = owner;
    const account = authenticatedAs(t, owner);
    const set = (choice: "yes" | "no") =>
        account.mutation(api.mail.setProductNews, { choice, countryCode: "VE", source: "settings" });
    const state = () => t.run((ctx) => ctx.db.query("mailState").unique());
    // Lets each step's requests finish before time moves on, or a retry would start while its run is still going.
    const drain = async () => {
        for (;;) {
            vi.advanceTimersByTime(10_000);
            await t.finishInProgressScheduledFunctions();
            const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
            if (jobs.every((job) => job.state.kind !== "pending" && job.state.kind !== "inProgress")) {
                return;
            }
        }
    };
    const reconcile = () => t.action(internal.mail.reconcileNews, {});
    const changeEmail = async () => {
        await t.run((ctx) =>
            ctx.runMutation(components.betterAuth.adapter.updateOne, {
                input: {
                    model: "user",
                    update: { email: "changed@example.com" },
                    where: [{ field: "_id", value: userId }],
                },
            })
        );
        await t.mutation(internal.mail.emailChanged, { userId });
    };
    return { account, changeEmail, drain, email, owner, reads, reconcile, set, state, t, upstream, userId, writes };
}

const unset = expect.objectContaining({
    event: "$set",
    properties: { $unset: ["email", "product_emails", "email_language", "email_plan"] },
});

test("a first no and a yes withdrawn before dispatch never send the address or create a person", async () => {
    const { drain, set, reads, writes } = await setup();
    await set("no");
    await drain();
    await set("yes");
    await set("no");
    await drain();
    expect([...reads, ...writes]).toStrictEqual([]);
});

const captured = (email: string, language = "en") =>
    expect.objectContaining({
        event: "$set",
        properties: { $set: { email, product_emails: true, email_language: language, email_plan: "free" } },
    });

test("a yes sends the address with analytics off, and a no only removes it", async () => {
    const { drain, email, set, state, t, userId, writes } = await setup();
    await set("yes");
    await drain();
    expect(writes).toStrictEqual([captured(email)]);
    writes.length = 0;
    await t.mutation(internal.mail.rememberLanguage, { language: "es", userId });
    await drain();
    expect(writes).toStrictEqual([captured(email, "es")]);
    writes.length = 0;
    await set("no");
    await drain();
    expect(writes).toStrictEqual([unset]);
    expect((await state())?.newsEmail).toBeUndefined();
});

test("a yes lifts an older unsubscribe, and sends nothing until that worked", async () => {
    const { drain, email, reconcile, set, upstream, writes } = await setup();
    upstream.pages = [[optOut(email, Date.now() - 1000)]];
    upstream.preferenceStatus = 503;
    await set("yes");
    await drain();
    const lift = { identifier: email, all_marketing: true };
    expect(writes).toStrictEqual([lift]);
    upstream.preferenceStatus = 200;
    await reconcile();
    await drain();
    expect(writes).toStrictEqual([lift, lift, captured(email)]);
});

test("a yes withdrawn during the lookup leaves the older unsubscribe in place", async () => {
    const { drain, email, reads, set, t, upstream, writes } = await setup();
    upstream.pages = [[optOut(email, Date.now() - 1000)]];
    let release = () => {};
    upstream.readGate = new Promise<void>((resolve) => {
        release = resolve;
    });
    await set("yes");
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    await set("no");
    release();
    await t.finishInProgressScheduledFunctions();
    await drain();
    expect(writes).toStrictEqual([]);
});

test("an unsubscribe turns the switch off however old it is, and one from before the yes does not", async () => {
    const { drain, email, reconcile, reads, set, state, upstream, writes } = await setup();
    await set("yes");
    await drain();
    upstream.pages = [[optOut(email, Date.now() - 86_400_000)]];
    await reconcile();
    expect((await state())?.productNews?.choice).toBe("yes");
    const at = Date.now() + 1;
    vi.advanceTimersByTime(30 * 86_400_000);
    upstream.pages = [[optOut(email.toUpperCase(), at + 1)], [optOut(email, at)]];
    writes.length = 0;
    await reconcile();
    await drain();
    expect(reads.every(({ host }) => host === "us.posthog.com")).toBeTruthy();
    expect((await state())?.productNews).toMatchObject({ at, choice: "no", source: "unsubscribe" });
    expect(writes).toStrictEqual([unset]);
});

test("a yes given while a no is still being sent wins", async () => {
    const { drain, email, set, state, t, upstream, writes } = await setup();
    await set("yes");
    await drain();
    writes.length = 0;
    let release = () => {};
    upstream.captureGate = new Promise<void>((resolve) => {
        release = resolve;
    });
    await set("no");
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(writes).toStrictEqual([unset]));
    await set("yes");
    release();
    await t.finishInProgressScheduledFunctions();
    await drain();
    expect(writes).toStrictEqual([unset, captured(email)]);
    await expect(state()).resolves.toMatchObject({ newsEmail: email, productNews: { choice: "yes" } });
});

test("a no goes through after an outage and an abandoned deletion", async () => {
    const { account, drain, reconcile, set, state, t, upstream, writes } = await setup();
    await set("yes");
    await drain();
    upstream.captureStatus = 503;
    await set("no");
    await drain();
    expect((await state())?.newsEmail).toBeDefined();
    upstream.captureStatus = 200;
    writes.length = 0;
    const { resumeSecret } = await account.mutation(api.accountDeletion.prepare, {});
    await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
    await reconcile();
    await drain();
    expect(writes).toStrictEqual([]);
    await t.run(async (ctx) => {
        for (const job of await ctx.db.query("accountDeletionJobs").collect()) {
            await ctx.db.delete(job._id);
        }
    });
    await reconcile();
    await drain();
    expect(writes).toStrictEqual([unset]);
    expect((await state())?.newsEmail).toBeUndefined();
});

test("a run cut off by a restart is picked up again", async () => {
    const { drain, email, reconcile, set, state, t, writes } = await setup();
    await set("yes");
    // What a restart leaves behind: the run is gone and its lease was never released.
    await t.run(async (ctx) => {
        for (const job of await ctx.db.system.query("_scheduled_functions").collect()) {
            await ctx.scheduler.cancel(job._id);
        }
        const row = await ctx.db.query("mailState").unique();
        if (!row) {
            throw new Error("expected a mail row");
        }
        await ctx.db.patch(row._id, { newsLeaseUntil: Date.now() + 60_000 });
    });
    await reconcile();
    await drain();
    expect(writes).toStrictEqual([]);
    vi.advanceTimersByTime(60_000);
    await reconcile();
    await drain();
    expect(writes).toStrictEqual([captured(email)]);
    expect((await state())?.newsDueAt).toBeUndefined();
});

test("a prompt left open elsewhere cannot overwrite an answer", async () => {
    const { account, set, state } = await setup();
    await set("no");
    await account.mutation(api.mail.setProductNews, { choice: "yes", countryCode: "US", source: "signup" });
    expect((await state())?.productNews?.choice).toBe("no");
    await set("yes");
    await account.mutation(api.mail.setProductNews, { choice: "no", countryCode: "US", source: "ask" });
    expect((await state())?.productNews?.choice).toBe("yes");
});

test("the plan follows an expiry with analytics off and no webhook", async () => {
    const { drain, owner, reconcile, set, t, writes } = await setup();
    await grantPro(t, owner, new Date(Date.now() + 1_800_000).toISOString());
    await set("yes");
    await drain();
    vi.advanceTimersByTime(86_460_000);
    await reconcile();
    await drain();
    const plan = (value: string) =>
        expect.objectContaining({ properties: { $set: expect.objectContaining({ email_plan: value }) } });
    expect(writes).toStrictEqual([plan("pro"), plan("free")]);
});

test("the link in an email sent before an address change still unsubscribes", async () => {
    const { changeEmail, drain, email, reconcile, set, state, upstream, writes } = await setup();
    await set("yes");
    await drain();
    await changeEmail();
    await drain();
    expect(writes).toStrictEqual([captured(email), captured("changed@example.com")]);
    writes.length = 0;
    const at = Date.now();
    upstream.pages = [[optOut(email, at)]];
    await reconcile();
    await drain();
    expect((await state())?.productNews).toMatchObject({ at, choice: "no", source: "unsubscribe" });
    expect(writes).toStrictEqual([unset]);
});

test("only a recent account verifying its address counts as a new one", async () => {
    const { state, t, userId } = await setup();
    vi.advanceTimersByTime(30 * 86_400_000);
    await t.mutation(internal.mail.claimWelcome, { language: "en", userId });
    expect((await state())?.newAccount).toBeFalsy();
});

test("a failed poll reports only the status and leaves the choice alone", async () => {
    const { drain, reconcile, set, state, upstream, writes } = await setup();
    await set("yes");
    await drain();
    writes.length = 0;
    upstream.readStatus = 403;
    await reconcile();
    expect((await state())?.productNews?.choice).toBe("yes");
    expect(writes).toStrictEqual([
        expect.objectContaining({
            event: "product_news_poll_failed",
            properties: { $process_person_profile: false, status: 403 },
        }),
    ]);
});

test("deletion erases a person recreated by a late capture", async () => {
    const { account, drain, owner, set, t, userId } = await setup();
    await grantPro(t, owner);
    await set("yes");
    await drain();
    let reached = false;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    let exists = true;
    vi.stubGlobal("fetch", async (input: URL) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/messaging_preferences/opt_outs/")) {
            return Response.json({ results: [], next: null });
        }
        if (url.pathname.endsWith("/i/v0/e/")) {
            reached = true;
            await gate;
            exists = true;
        }
        if (url.pathname.endsWith("/persons/bulk_delete/")) {
            exists = false;
        }
        return Response.json({ deletion_errors: [] });
    });
    await t.mutation(internal.mail.rememberLanguage, { language: "es", userId });
    await vi.advanceTimersByTimeAsync(100);
    await vi.waitFor(() => expect(reached).toBeTruthy());
    const { resumeSecret } = await account.mutation(api.accountDeletion.prepare, {});
    await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
    await t.mutation(api.accountDeletion.advance, { resumeSecret });
    await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
    expect(exists).toBeFalsy();
    release();
    await t.finishInProgressScheduledFunctions();
    await vi.advanceTimersByTimeAsync(100);
    await t.finishInProgressScheduledFunctions();
    expect(exists).toBeFalsy();
});
