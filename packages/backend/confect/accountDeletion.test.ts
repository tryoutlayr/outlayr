/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import { RateLimiter } from "@convex-dev/rate-limiter";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import workpoolTest from "@convex-dev/workpool/test";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { api, components, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { consumeGoogleLocalReceipt, DELETION_JOBS_PER_USER } from "./accountDeletion";
import type { DeletionJob } from "./accountDeletion";
import { rateLimiter as enrichmentLimiter } from "./enrichment";
import { createAuth } from "./lib/betterAuth";
import { FREE_CAPTURE_CONFIG } from "./lib/captures";
import { fixedBurst } from "./lib/limits";
import { photoKeyFor } from "./lib/photoKeys";
import { runEdge } from "./lib/runEdge";
import { sha256Hex } from "./lib/sha256Hex";
import { isPro, syncLimiter } from "./revenuecat";
import { authenticatedAs, grantPro, linkNotionAccount, modules, seedAuthUser } from "./test.helpers";

/** Relative to the run, or the fixture expires on a calendar date. */
const UNEXPIRED = Date.now() + 60 * 60 * 1000;

const job: DeletionJob = {
    errorCode: null,
    expiresAt: UNEXPIRED,
    googleReceiptChallengeHash: null,
    googleReceiptDigest: null,
    phase: "prepared",
    provider: null,
    secretHash: "hash",
    userId: "user-id",
};

describe("resumable account deletion", () => {
    it("rejects a Google local receipt bound to another deletion job", async () => {
        const receipt = "receipt-for-job-a";
        const jobA: DeletionJob = {
            ...job,
            googleReceiptChallengeHash: await runEdge(sha256Hex(receipt)),
            phase: "prepared",
        };
        const jobB: DeletionJob = {
            ...job,
            googleReceiptChallengeHash: await runEdge(sha256Hex("receipt-for-job-b")),
            phase: "prepared",
        };

        await expect(runEdge(consumeGoogleLocalReceipt(jobB, receipt))).rejects.toThrow("does not match");
        await expect(runEdge(consumeGoogleLocalReceipt(jobA, receipt))).resolves.toMatchObject({
            phase: "providersRevoked",
            provider: "googleLocalReceipt",
        });
    });

    it("accepts one replay of the same Google local receipt without claiming provider attestation", async () => {
        const receipt = "receipt-for-job";
        const prepared: DeletionJob = {
            ...job,
            googleReceiptChallengeHash: await runEdge(sha256Hex(receipt)),
            phase: "prepared",
        };
        const consumed = await runEdge(consumeGoogleLocalReceipt(prepared, receipt));

        expect(consumed.provider).toBe("googleLocalReceipt");
        expect(consumed.googleReceiptChallengeHash).toBeNull();
        expect(consumed.googleReceiptDigest).toBe(await runEdge(sha256Hex(receipt)));
        await expect(runEdge(consumeGoogleLocalReceipt(consumed, receipt))).resolves.toBe(consumed);
    });
});

function stubUpstream(status: number, deletionErrors: unknown[] = []) {
    const fetchMock = vi.fn(async (_input: URL, _init?: RequestInit) =>
        Response.json({ deletion_errors: deletionErrors }, { status })
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

async function purgedJob() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    const owner = await seedAuthUser(t);
    await grantPro(t, owner);
    const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
    await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
    await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({ phase: "purged" });
    return { owner, resumeSecret, t };
}

describe("preparing a deletion", () => {
    it("refuses a new request once the account is holding the cap", async () => {
        const t = convexTest(schema, modules);
        revenuecatTest.register(t);
        const owner = await seedAuthUser(t);
        await grantPro(t, owner);

        for (let n = 0; n < DELETION_JOBS_PER_USER; n += 1) {
            await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
        }

        await expect(authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {})).rejects.toThrow(
            "too many open deletion requests"
        );
    });
});

describe("sweeping abandoned jobs", () => {
    async function sweepWith(phase: DeletionJob["phase"], provider: DeletionJob["provider"]): Promise<number> {
        const t = convexTest(schema, modules);
        revenuecatTest.register(t);
        await t.run(async (ctx) => {
            await ctx.db.insert("accountDeletionJobs", { ...job, expiresAt: 0, phase, provider });
        });

        await t.mutation(internal.accountDeletion.cleanupExpired, {});

        return await t.run(async (ctx) => (await ctx.db.query("accountDeletionJobs").collect()).length);
    }

    it("reclaims one abandoned after a Google local receipt, which revoked nothing upstream", async () => {
        await expect(sweepWith("providersRevoked", "googleLocalReceipt")).resolves.toBe(0);
    });

    it("reclaims one abandoned on the password path, which had nothing to revoke", async () => {
        await expect(sweepWith("providersRevoked", "credentialOnly")).resolves.toBe(0);
    });

    it("keeps one that already revoked the user's Apple credential", async () => {
        await expect(sweepWith("providersRevoked", "appleServerRevoked")).resolves.toBe(1);
    });

    it("still reclaims an expired prepared job", async () => {
        await expect(sweepWith("prepared", null)).resolves.toBe(0);
    });

    it("keeps the write barrier after the first purge batch even when the secret expires", async () => {
        const { t, userId, resume, start } = await preparedAccount();
        await t.run((ctx) => ctx.db.insert("convertedPayments", { userId, localId: "row", transferId: "transfer" }));
        await start();
        await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({
            phase: "providersRevoked",
        });
        await t.run(async (ctx) => {
            const current = await ctx.db.query("accountDeletionJobs").unique();
            if (current) {
                await ctx.db.patch(current._id, { expiresAt: 0 });
            }
        });
        await t.mutation(internal.accountDeletion.cleanupExpired, {});
        await expect(t.query(internal.accountStatus.isLive, { userId })).resolves.toBeFalsy();
        await expect(t.query(api.accountDeletion.poll, resume)).resolves.toMatchObject({ phase: "providersRevoked" });
        await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({ phase: "purged" });
    });

    it("keeps a fully purged job awaiting upstream erasure", async () => {
        await expect(sweepWith("purged", null)).resolves.toBe(1);
    });
});

describe("billing erasure", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it("erases every matching Stripe customer across search pages before finishing billing", async () => {
        vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_deletion");
        const { owner, resumeSecret, t } = await purgedJob();
        const customers = new Set(["cus_first", "cus_second", "cus_third"]);
        vi.stubGlobal("fetch", async (input: URL, init?: RequestInit) => {
            const url = new URL(input);
            if (url.pathname === "/v1/customers/search") {
                expect(url.searchParams.get("query")).toBe(`metadata['app_user_id']:'${owner.userId}'`);
                if (url.searchParams.get("page") === "page+2") {
                    return Response.json({ data: [{ id: "cus_third" }], has_more: false });
                }
                return Response.json({
                    data: [{ id: "cus_first" }, { id: "cus_second" }],
                    has_more: true,
                    next_page: "page+2",
                });
            }
            if (url.hostname === "api.stripe.com" && init?.method === "DELETE") {
                customers.delete(url.pathname.slice("/v1/customers/".length));
            }
            return Response.json({ deletion_errors: [] });
        });
        await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).resolves.toMatchObject({
            phase: "billingErased",
        });
        expect(customers.size).toBe(0);
    });

    it("erases upstream first, then the mirror, and only then lets auth deletion proceed", async () => {
        const fetchMock = stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "purged",
        });
        await expect(t.run((ctx) => runEdge(isPro(ctx, owner.userId)))).resolves.toBeTruthy();

        await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).resolves.toMatchObject({
            phase: "billingErased",
        });

        const requests = fetchMock.mock.calls.map(([input, init]) => ({
            body: init?.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : init?.body,
            method: init?.method,
            url: String(input),
        }));
        expect(requests).toContainEqual(
            expect.objectContaining({
                method: "DELETE",
                url: `https://api.revenuecat.com/v1/subscribers/${owner.userId}`,
            })
        );
        expect(requests).toContainEqual({
            body: JSON.stringify({ delete_events: true, delete_recordings: true, distinct_ids: [owner.userId] }),
            method: "POST",
            url: "https://us.posthog.com/api/projects/12345/persons/bulk_delete/",
        });
        await expect(t.run((ctx) => runEdge(isPro(ctx, owner.userId)))).resolves.toBeFalsy();
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "authDeleting",
        });
    });

    it("keeps the job at purged, mirror intact, when the upstream erase fails", async () => {
        stubUpstream(500);
        const { owner, resumeSecret, t } = await purgedJob();

        await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).rejects.toThrow("500");

        await expect(t.query(api.accountDeletion.poll, { resumeSecret })).resolves.toMatchObject({ phase: "purged" });
        await expect(t.run((ctx) => runEdge(isPro(ctx, owner.userId)))).resolves.toBeTruthy();
    });

    it("keeps the job at purged when PostHog reports a person it could not delete", async () => {
        stubUpstream(202, [{ person_uuid: "person" }]);
        const { resumeSecret, t } = await purgedJob();

        await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).rejects.toThrow("PostHog");

        await expect(t.query(api.accountDeletion.poll, { resumeSecret })).resolves.toMatchObject({ phase: "purged" });
    });
});

async function expire(t: TestConvex<typeof schema>, resumeSecret: string) {
    const secretHash = await runEdge(sha256Hex(resumeSecret));
    await t.run(async (ctx) => {
        const row = await ctx.db
            .query("accountDeletionJobs")
            .withIndex("by_secretHash", (q) => q.eq("secretHash", secretHash))
            .unique();
        if (row) {
            await ctx.db.patch(row._id, { expiresAt: 0 });
        }
    });
}

describe("an abandoned deletion past its TTL", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("still finishes, because the ledger is already gone", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await expire(t, resumeSecret);

        await expect(t.query(api.accountDeletion.poll, { resumeSecret })).resolves.toMatchObject({
            phase: "purged",
        });
        await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).resolves.toMatchObject({
            phase: "billingErased",
        });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "complete",
        });
        await expect(authRows(t, "user", owner.userId)).resolves.toHaveLength(0);
    });

    it("erases PostHog again after ingestion lag, so an event sent just before deletion cannot recreate the person", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        const before = Date.now();
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        const delayed = await t.run(async (ctx) =>
            (await ctx.db.system.query("_scheduled_functions").collect()).filter(
                (scheduled) =>
                    scheduled.name.includes("eraseLateWrites") &&
                    scheduled.scheduledTime >= before + 10 * 60 * 1000 &&
                    (scheduled.args[0] as { userId?: string }).userId === owner.userId
            )
        );
        expect(delayed).not.toHaveLength(0);
    });

    it("still refuses to START destroying without fresh reauthentication", async () => {
        const t = convexTest(schema, modules);
        revenuecatTest.register(t);
        const owner = await seedAuthUser(t);
        await grantPro(t, owner);
        const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
        await expire(t, resumeSecret);

        await expect(t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret })).rejects.toThrow(
            "expired"
        );
    });
});

interface AuthRow {
    _id: string;
    userId?: string;
}

function authRows(t: TestConvex<typeof schema>, model: "account" | "session" | "user", userId: string) {
    return t.run(async (ctx) => {
        const page = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
            model,
            paginationOpts: { cursor: null, numItems: 100 },
            where: [{ field: model === "user" ? "_id" : "userId", operator: "eq", value: userId }],
        })) as { page: AuthRow[] };
        return page.page;
    });
}

async function linkAppleAccount(t: TestConvex<typeof schema>, userId: string) {
    const now = Date.now();
    await t.run((ctx) =>
        ctx.runMutation(components.betterAuth.adapter.create, {
            input: {
                data: {
                    accessToken: "apple-access-token",
                    accountId: "apple-subject",
                    createdAt: now,
                    providerId: "apple",
                    refreshToken: "apple-refresh-token",
                    updatedAt: now,
                    userId,
                },
                model: "account",
            },
        })
    );
}

async function linkGoogleAccount(t: TestConvex<typeof schema>, userId: string) {
    const now = Date.now();
    await t.run((ctx) =>
        ctx.runMutation(components.betterAuth.adapter.create, {
            input: {
                data: {
                    accountId: "google-subject",
                    createdAt: now,
                    providerId: "google",
                    refreshToken: "google-refresh-token",
                    updatedAt: now,
                    userId,
                },
                model: "account",
            },
        })
    );
}

describe("deleting a guest by ID", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    async function seed(guest: boolean, link?: (t: TestConvex<typeof schema>, userId: string) => Promise<void>) {
        const t = convexTest(schema, modules);
        mcpTest.register(t);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const { userId } = await seedAuthUser(t, { guest });
        const now = Date.now();
        await t.run(async (ctx) => {
            await ctx.runMutation(components.betterAuth.adapter.create, {
                input: {
                    data: { accountId: userId, createdAt: now, providerId: "credential", updatedAt: now, userId },
                    model: "account",
                },
            });
            await ctx.db.insert("convertedPayments", { localId: "row", transferId: "transfer", userId });
            await ctx.db.insert("analyticsChoices", { deviceId: "phone", profileId: "personal", share: true, userId });
        });
        const accepted = await t.mutation(internal.oriChats.accept, {
            message: "{}",
            messageId: "message",
            profileId: null,
            runId: "run",
            threadId: "chat",
            title: null,
            userId,
        });
        if (accepted.status !== "accepted") {
            throw new Error(accepted.status);
        }
        await t.mutation(internal.oriStreamLog.open, {
            batch: 0,
            chatId: accepted.chatId,
            chunks: ["{}"],
            finished: false,
            runId: "run",
            userId,
            writer: "writer",
        });
        await link?.(t, userId);
        const rows = async () => ({
            accounts: await authRows(t, "account", userId),
            chats: await t.run(async ({ db }) =>
                (
                    await Promise.all(
                        (["oriChats", "oriChatRuns", "oriStreamRuns", "oriStreamChunks"] as const).map((table) =>
                            db.query(table).collect()
                        )
                    )
                ).flat()
            ),
            choices: await t.run((ctx) => ctx.db.query("analyticsChoices").collect()),
            jobs: await t.run((ctx) => ctx.db.query("accountDeletionJobs").collect()),
            payments: await t.run((ctx) => ctx.db.query("convertedPayments").collect()),
            sessions: await authRows(t, "session", userId),
            users: await authRows(t, "user", userId),
        });
        return {
            rows,
            settle: () => t.finishAllScheduledFunctions(vi.runAllTimers),
            start: () => t.action(internal.accountDeletion.startForGuest, { userId }),
        };
    }

    it("refuses a registered user before creating a job or removing any data", async () => {
        stubUpstream(200);
        const { rows, start } = await seed(false);
        const before = await rows();

        await expect(start()).rejects.toMatchObject({ data: { _tag: "DeletionRefused", reason: "notGuest" } });
        await expect(rows()).resolves.toStrictEqual(before);
    });

    it("refuses a guest with an Apple link before creating a job or erasing anything upstream", async () => {
        const upstream = stubUpstream(200);
        const { rows, start } = await seed(true, linkAppleAccount);
        const before = await rows();

        await expect(start()).rejects.toMatchObject({ data: { _tag: "DeletionRefused", reason: "providerLinked" } });
        await expect(rows()).resolves.toStrictEqual(before);
        expect(upstream).not.toHaveBeenCalled();
    });

    it("keeps the guest intact when the legacy PostHog project cannot be erased", async () => {
        vi.stubEnv("POSTHOG_REGION", "eu");
        vi.stubEnv("POSTHOG_LEGACY_REGION", "us");
        vi.stubEnv("POSTHOG_LEGACY_PROJECT_ID", "9876");
        vi.stubEnv("POSTHOG_LEGACY_PERSONAL_API_KEY", "");
        const upstream = stubUpstream(200);
        const { rows, start } = await seed(true);
        const before = await rows();

        await expect(start()).rejects.toThrow("POSTHOG_LEGACY");
        await expect(rows()).resolves.toStrictEqual(before);
        expect(upstream).not.toHaveBeenCalled();
    });

    it("finishes purging a guest, its chats and its sign-in records even without a billing customer", async () => {
        vi.useFakeTimers();
        const { rows, settle, start } = await seed(true);
        stubUpstream(200).mockImplementationOnce(async () => {
            await expect(start()).rejects.toMatchObject({ data: { _tag: "DeletionRefused", reason: "inProgress" } });
            return new Response(null, { status: 404 });
        });

        await expect(start()).resolves.toStrictEqual({ deleted: true });
        await settle();
        await expect(rows()).resolves.toMatchObject({
            accounts: [],
            chats: [],
            choices: [],
            jobs: [{ phase: "complete", userId: null }],
            payments: [],
            sessions: [],
            users: [],
        });
    });

    it("leaves the completed job alone when the guest is already gone", async () => {
        const upstream = stubUpstream(200);
        const { rows, start } = await seed(true);
        await expect(start()).resolves.toStrictEqual({ deleted: true });
        const after = await rows();
        upstream.mockClear();

        await expect(start()).resolves.toStrictEqual({ deleted: false });
        await expect(rows()).resolves.toStrictEqual(after);
        expect(upstream).not.toHaveBeenCalled();
    });
});

describe("deleting a password account", () => {
    async function preparedFor(link?: (t: TestConvex<typeof schema>, userId: string) => Promise<void>) {
        const t = convexTest(schema, modules);
        mcpTest.register(t);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const owner = await seedAuthUser(t);
        await link?.(t, owner.userId);
        const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
        return { resumeSecret, t };
    }

    it("purges the converted payment records with the account", async () => {
        const t = convexTest(schema, modules);
        mcpTest.register(t);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const owner = await seedAuthUser(t);
        await t.run((ctx) =>
            ctx.db.insert("convertedPayments", { localId: "row", transferId: "transfer", userId: owner.userId })
        );
        const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
        await expect(t.mutation(api.accountDeletion.recordCredentialOnly, { resumeSecret })).resolves.toMatchObject({
            phase: "providersRevoked",
        });

        // The purge stops at the first table with rows, so the records go on this pass and the phase waits for
        // the next.
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "providersRevoked",
        });
        await expect(t.run((ctx) => ctx.db.query("convertedPayments").collect())).resolves.toHaveLength(0);
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "purged",
        });
    });

    it("goes on to the purge when the only other link is a Notion import connection", async () => {
        const { resumeSecret, t } = await preparedFor(linkNotionAccount);

        await expect(t.mutation(api.accountDeletion.recordCredentialOnly, { resumeSecret })).resolves.toMatchObject({
            phase: "providersRevoked",
        });
    });

    it("goes on when Google is linked, which the server revokes at the end", async () => {
        const { resumeSecret, t } = await preparedFor(linkGoogleAccount);

        await expect(t.mutation(api.accountDeletion.recordCredentialOnly, { resumeSecret })).resolves.toMatchObject({
            phase: "providersRevoked",
        });
    });

    it("refuses an account that also signs in with Apple", async () => {
        const { resumeSecret, t } = await preparedFor(linkAppleAccount);

        await expect(t.mutation(api.accountDeletion.recordCredentialOnly, { resumeSecret })).rejects.toThrow(
            "has to be revoked first"
        );
    });
});

async function connectAgent(t: TestConvex<typeof schema>, userId: string) {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    await t.action(internal.mcp.createApiKeyForUser, { userId });
}

async function seedGrants(t: TestConvex<typeof schema>, userId: string, count: number) {
    await t.run(async (ctx) => {
        for (let n = 0; n < count; n += 1) {
            await ctx.runMutation(components.mcp.grants.createApiKey, {
                userId,
                name: "agent",
                resource: "https://example.convex.site/mcp",
                scopes: ["ledger:read"],
                hash: `hash-${n}`,
            });
        }
    });
}

const agentConnections = (t: TestConvex<typeof schema>, userId: string) =>
    t.run((ctx) => ctx.runQuery(components.mcp.grants.list, { userId }));

const device = { deviceId: "phone", key: "k".repeat(43) };
const capture = {
    aiConsent: AI_CONSENT_VERSION,
    categoryTree: [],
    groundedLookup: false,
    income: false,
    name: "Blue Bottle",
};

async function preparedAccount() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    const owner = await seedAuthUser(t);
    const client = authenticatedAs(t, owner);
    const preparation = await client.mutation(api.accountDeletion.prepare, {});
    const resume = { resumeSecret: preparation.resumeSecret };
    const start = () => t.mutation(api.accountDeletion.recordCredentialOnly, resume);
    const signInAgain = async () => {
        const now = Date.now();
        const session = await t.run((ctx) =>
            ctx.runMutation(components.betterAuth.adapter.create, {
                input: {
                    data: {
                        createdAt: now,
                        expiresAt: UNEXPIRED,
                        token: "new-session",
                        updatedAt: now,
                        userId: owner.userId,
                    },
                    model: "session",
                },
            })
        );
        return authenticatedAs(t, { ...owner, sessionId: session._id });
    };
    return { client, preparation, resume, signInAgain, start, t, userId: owner.userId };
}

describe("recovering a lost deletion secret", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each(["password", "apple", "google"] as const)(
        "finishes the same %s job after a new sign-in mid-purge",
        async (provider) => {
            const { client, preparation, resume, signInAgain, t, userId } = await preparedAccount();
            await t.run((ctx) =>
                ctx.db.insert("convertedPayments", { localId: "row", transferId: "transfer", userId })
            );
            const revoke = (credentials: typeof preparation) => {
                const args = { resumeSecret: credentials.resumeSecret };
                if (provider === "apple") {
                    return t.mutation(api.accountDeletion.recordAppleRevocation, args);
                }
                if (provider === "google") {
                    return t.mutation(api.accountDeletion.submitGoogleLocalReceipt, {
                        receiptChallenge: credentials.receiptChallenge,
                        resumeSecret: credentials.resumeSecret,
                    });
                }
                return t.mutation(api.accountDeletion.recordCredentialOnly, args);
            };
            await revoke(preparation);
            await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({
                phase: "providersRevoked",
            });
            const readJob = () => t.run((ctx) => ctx.db.query("accountDeletionJobs").unique());
            const original = await readJob();
            await expect(client.mutation(api.accountDeletion.prepare, {})).rejects.toThrow("Unauthenticated");
            const signedIn = await signInAgain();
            await expect(signedIn.query(internal.revenuecat.sessionUserId, {})).resolves.toBeNull();
            const fresh = await signedIn.mutation(api.accountDeletion.prepare, {});
            const recovered = { resumeSecret: fresh.resumeSecret };
            expect(fresh.resumeSecret).not.toBe(resume.resumeSecret);
            await expect(readJob()).resolves.toMatchObject({
                _id: original?._id,
                googleReceiptChallengeHash: original?.googleReceiptChallengeHash,
                googleReceiptDigest: original?.googleReceiptDigest,
                provider: original?.provider,
            });
            await expect(authRows(t, "session", userId)).resolves.toHaveLength(0);
            await expect(signedIn.query(internal.revenuecat.sessionUserId, {})).resolves.toBeNull();
            await expect(t.query(api.accountDeletion.poll, resume)).resolves.toBeNull();
            if (provider === "apple") {
                await expect(t.query(internal.accountDeletion.resumeUserId, resume)).rejects.toThrow("cannot revoke");
                const response = await t.fetch("/api/auth/apple/revoke", {
                    body: JSON.stringify(recovered),
                    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
                    method: "POST",
                });
                await expect(response.json()).resolves.toStrictEqual({ revoked: true });
            }
            await expect(revoke(fresh)).resolves.toMatchObject({ phase: "providersRevoked" });
            stubUpstream(200);
            await expect(t.mutation(api.accountDeletion.advance, recovered)).resolves.toMatchObject({
                phase: "purged",
            });
            await t.action(api.accountDeletion.eraseBilling, recovered);
            await t.mutation(api.accountDeletion.advance, recovered);
            await expect(t.mutation(api.accountDeletion.advance, recovered)).resolves.toMatchObject({
                phase: "complete",
            });
            await expect(authRows(t, "user", userId)).resolves.toHaveLength(0);
        }
    );

    it("replays every provider step after a purge even when the sign-in provider changed", async () => {
        const { resumeSecret, t } = await purgedJob();
        const resume = { resumeSecret };
        const status = { phase: "purged" };
        await expect(t.mutation(api.accountDeletion.recordCredentialOnly, resume)).resolves.toMatchObject(status);
        await expect(t.mutation(api.accountDeletion.recordAppleRevocation, resume)).resolves.toMatchObject(status);
        await expect(
            t.mutation(api.accountDeletion.submitGoogleLocalReceipt, { ...resume, receiptChallenge: "fresh" })
        ).resolves.toMatchObject(status);
    });
});

describe("writes during account deletion", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it("hides a new sign-in from queries once deletion starts", async () => {
        const { client, signInAgain, start, userId } = await preparedAccount();
        await expect(client.query(internal.revenuecat.sessionUserId, {})).resolves.toBe(userId);
        await start();
        await expect((await signInAgain()).query(internal.revenuecat.sessionUserId, {})).resolves.toBeNull();
    });

    it("prevents both the original device and a new sign-in from registering or queuing captures", async () => {
        const { client, signInAgain, start, t } = await preparedAccount();
        await expect(client.mutation(api.captureLookup.register, device)).resolves.toBeTruthy();
        await start();
        for (const caller of [client, await signInAgain()]) {
            await expect(caller.mutation(api.captureLookup.register, device)).rejects.toThrow("Unauthenticated");
            await expect(
                caller.mutation(api.enrichmentQueue.enqueue, { ...capture, localId: "entry" })
            ).rejects.toThrow("Unauthenticated");
        }
        await expect(t.run((ctx) => ctx.db.query("captureKeys").first())).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.query("enrichmentJobs").first())).resolves.toBeNull();
    });

    it("hides a new sign-in from billing actions once deletion starts", async () => {
        const { client, signInAgain, start } = await preparedAccount();
        vi.stubEnv("REVENUECAT_SECRET_KEY", "");
        await expect(client.action(api.billing.plan, {})).resolves.toMatchObject({ state: "unbilled" });
        await start();
        await expect((await signInAgain()).action(api.billing.plan, {})).resolves.toBeNull();
    });

    it.each(["password", "apple", "google"] as const)(
        "revokes sessions, agent grants and device keys before the first %s purge",
        async (provider) => {
            const { client, preparation, resume, t, userId } = await preparedAccount();
            await connectAgent(t, userId);
            await client.mutation(api.captureLookup.register, device);
            await expect(agentConnections(t, userId)).resolves.toHaveLength(1);
            const revoke = {
                apple: () => t.mutation(api.accountDeletion.recordAppleRevocation, resume),
                google: () =>
                    t.mutation(api.accountDeletion.submitGoogleLocalReceipt, {
                        receiptChallenge: preparation.receiptChallenge,
                        resumeSecret: preparation.resumeSecret,
                    }),
                password: () => t.mutation(api.accountDeletion.recordCredentialOnly, resume),
            };
            await revoke[provider]();
            await expect(authRows(t, "session", userId)).resolves.toHaveLength(0);
            await expect(agentConnections(t, userId)).resolves.toHaveLength(0);
            await expect(t.run((ctx) => ctx.db.query("captureKeys").first())).resolves.toBeNull();
        }
    );

    // Before `purged`, an abandoned credential-only job can revive the account, so its billing must survive.
    it.each([true, false])(
        "erases a subscriber recreated after billing was erased (billing passed: %s)",
        async (passed) => {
            vi.useFakeTimers();
            try {
                const { client, resume, start, t, userId } = await preparedAccount();
                let subscriber = false;
                let eraseFailed = false;
                vi.stubGlobal("fetch", async (input: URL, init?: RequestInit) => {
                    if (String(input) === `https://api.revenuecat.com/v1/subscribers/${userId}`) {
                        if (init?.method !== "DELETE") {
                            await start();
                            if (passed) {
                                await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({
                                    phase: "purged",
                                });
                            }
                            subscriber = true;
                            return Response.json({ subscriber: {} });
                        }
                        if (!eraseFailed) {
                            eraseFailed = true;
                            return Response.json({}, { status: 503 });
                        }
                        subscriber = false;
                        return Response.json({}, { status: 404 });
                    }
                    return Response.json({ deletion_errors: [] });
                });
                await client.action(api.revenuecat.syncFromStore, {});
                expect(subscriber).toBeTruthy();
                vi.advanceTimersByTime(0);
                await t.finishInProgressScheduledFunctions();
                vi.advanceTimersByTime(60_000);
                await t.finishInProgressScheduledFunctions();
                expect(subscriber).toBe(!passed);

                // An upstream request can still commit after the first successful cleanup.
                subscriber = true;
                vi.advanceTimersByTime(14 * 60_000);
                await t.finishInProgressScheduledFunctions();
                expect(subscriber).toBe(!passed);
            } finally {
                vi.useRealTimers();
            }
        }
    );

    it.each([
        ["answered 504", () => Response.json({}, { status: 504 })],
        ["sent an unreadable body", () => new Response("{", { status: 200 })],
    ])("rechecks a store read that %s for a deletion that starts afterwards", async (_, answer) => {
        vi.useFakeTimers();
        try {
            const { client, resume, start, t, userId } = await preparedAccount();
            let subscriber = false;
            vi.stubGlobal("fetch", async (input: URL, init?: RequestInit) => {
                if (String(input) !== `https://api.revenuecat.com/v1/subscribers/${userId}`) {
                    return Response.json({ deletion_errors: [] });
                }
                subscriber = init?.method !== "DELETE";
                return subscriber ? answer() : Response.json({}, { status: 404 });
            });
            await client.action(api.revenuecat.syncFromStore, {});
            expect(subscriber).toBeTruthy();
            await start();
            await t.mutation(api.accountDeletion.advance, resume);
            vi.advanceTimersByTime(15 * 60_000);
            await t.finishInProgressScheduledFunctions();
            expect(subscriber).toBeFalsy();
        } finally {
            vi.useRealTimers();
        }
    });

    it("retries a queued RevenueCat deletion before the delayed confirmation", async () => {
        vi.useFakeTimers();
        try {
            const { owner, t } = await purgedJob();
            let subscriber = "present";
            vi.stubGlobal("fetch", async (input: URL) => {
                if (String(input) !== `https://api.revenuecat.com/v1/subscribers/${owner.userId}`) {
                    return Response.json({ deletion_errors: [] });
                }
                if (subscriber === "present") {
                    subscriber = "queued";
                    return Response.json({});
                }
                subscriber = "gone";
                return Response.json({}, { status: 404 });
            });
            await t.action(internal.accountDeletion.eraseLateWrites, { userId: owner.userId, attempt: 1 });
            expect(subscriber).toBe("queued");
            vi.advanceTimersByTime(60_000);
            await t.finishInProgressScheduledFunctions();
            expect(subscriber).toBe("gone");
        } finally {
            vi.useRealTimers();
        }
    });

    it("rejects MCP tools even if a token survives the first revocation page", async () => {
        vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
        const { client, t, userId, start } = await preparedAccount();
        const { apiKey, id } = await client.action(api.mcp.createApiKey, { name: "agent" });
        await seedGrants(t, userId, 12);
        await start();
        expect((await agentConnections(t, userId)).some((grant) => grant._id === id)).toBeTruthy();
        const response = await t.fetch("/mcp", {
            method: "POST",
            headers: {
                accept: "application/json, text/event-stream",
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json",
                "mcp-protocol-version": "2025-06-18",
            },
            body: JSON.stringify({
                id: 1,
                jsonrpc: "2.0",
                method: "tools/call",
                params: { name: "whoami", arguments: {} },
            }),
        });
        expect(response.status).toBe(401);
    });

    it("drains credentials in pages before removing ledger data", async () => {
        const { t, userId, resume, start } = await preparedAccount();
        const now = Date.now();
        await t.run(async (ctx) => {
            await ctx.db.insert("convertedPayments", { userId, localId: "row", transferId: "transfer" });
            for (let n = 0; n < 201; n += 1) {
                await ctx.runMutation(components.betterAuth.adapter.create, {
                    input: {
                        model: "session",
                        data: { createdAt: now, updatedAt: now, expiresAt: UNEXPIRED, userId, token: `session-${n}` },
                    },
                });
                await ctx.db.insert("captureKeys", { userId, deviceId: String(n), keyHash: String(n) });
            }
        });
        await seedGrants(t, userId, 13);
        await start();
        const keys = () => t.run((ctx) => ctx.db.query("captureKeys").first());
        const ledger = () => t.run((ctx) => ctx.db.query("convertedPayments").first());
        await expect(keys()).resolves.not.toBeNull();
        await expect(agentConnections(t, userId)).resolves.not.toHaveLength(0);
        await expect(authRows(t, "session", userId)).resolves.not.toHaveLength(0);
        await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({
            phase: "providersRevoked",
        });
        await expect(ledger()).resolves.not.toBeNull();
        await t.mutation(api.accountDeletion.advance, resume);
        await expect(keys()).resolves.toBeNull();
        await expect(agentConnections(t, userId)).resolves.toHaveLength(0);
        await expect(authRows(t, "session", userId)).resolves.toHaveLength(0);
        await expect(ledger()).resolves.toBeNull();
    });

    it("refuses HTTP captures even if a device key survived revocation", async () => {
        const { start, t, userId } = await preparedAccount();
        await start();
        const keyHash = await runEdge(sha256Hex(device.key));
        await t.run((ctx) => ctx.db.insert("captureKeys", { deviceId: device.deviceId, keyHash, userId }));
        workpoolTest.register(t, "enrichmentPool");
        stubUpstream(500);
        const response = await t.fetch("/capture/enrich", {
            body: JSON.stringify({ ...capture, captureId: "entry" }),
            headers: { Authorization: `Bearer ${device.key}`, "Content-Type": "application/json" },
            method: "POST",
        });
        expect(response.status).toBe(403);
        await expect(t.run((ctx) => ctx.db.query("enrichmentJobs").first())).resolves.toBeNull();
    });

    it.each(["claimer", "owner"])(
        "refuses a referral if the %s starts deleting before the claim commits",
        async (role) => {
            const { start, t, userId } = await preparedAccount();
            const other = await seedAuthUser(t);
            const code = "ABCDEF";
            await t.run((ctx) =>
                ctx.db.insert("referralCodes", { code, userId: role === "owner" ? userId : other.userId })
            );
            await start();
            await expect(
                t.mutation(internal.referrals.claim, {
                    code,
                    hadPro: false,
                    userId: role === "claimer" ? userId : other.userId,
                })
            ).resolves.toBe("invalid");
            await expect(t.run((ctx) => ctx.db.query("referrals").first())).resolves.toBeNull();
            await expect(t.run((ctx) => ctx.db.query("referralRewards").first())).resolves.toBeNull();
        }
    );

    it.each(["providersRevoked", "complete"])(
        "prevents late writes and releases uploaded bytes at %s",
        async (phase) => {
            stubUpstream(200);
            const { resume, start, t, userId } = await preparedAccount();
            await start();
            if (phase === "complete") {
                await t.mutation(api.accountDeletion.advance, resume);
                await t.action(api.accountDeletion.eraseBilling, resume);
                await t.mutation(api.accountDeletion.advance, resume);
                await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({ phase });
            }
            await t.mutation(internal.mail.rememberLanguage, { language: "es", userId });
            await t.mutation(internal.featureRequests.record, {
                appVersion: "1",
                locale: "es",
                notify: true,
                osName: "ios",
                osVersion: "18",
                reason: "",
                submissionId: "late",
                userId,
                wish: "Export reports",
            });
            const key = photoKeyFor(userId, "late.jpg");
            const storageId = await t.run(async (ctx) => {
                const id = await ctx.storage.store(new Blob(["photo"]));
                await ctx.db.insert("photoObjects", { key, storageId: id });
                return id;
            });
            await t.mutation(internal.photos.recordPhotoSize, { bytes: 5, key });
            await t.mutation(internal.revenuecat.mirrorSubscriber, {
                appUserId: userId,
                subscriber: JSON.stringify({
                    entitlements: {
                        pro: {
                            expires_date: null,
                            product_identifier: "lifetime",
                            purchase_date: new Date().toISOString(),
                        },
                    },
                }),
            });
            const remaining = await t.run(async (ctx) => ({
                feature: await ctx.db.query("featureRequests").first(),
                mail: await ctx.db.query("mailState").first(),
                object: await ctx.db.query("photoObjects").first(),
                photo: await ctx.db.query("photoSizes").first(),
                pro: await runEdge(isPro(ctx, userId)),
                stored: await ctx.storage.getUrl(storageId),
            }));
            expect(remaining).toStrictEqual({
                feature: null,
                mail: null,
                object: null,
                photo: null,
                pro: false,
                stored: null,
            });
        }
    );

    it("does not leave stream credits when a grant arrives after the thread is forgotten", async () => {
        const { client, t, userId } = await preparedAccount();
        const threadId = await t.run((ctx) => ctx.db.insert("voiceThreads", { userId }));
        await t.mutation(internal.voiceEntry.forgetUser, { userId });
        await expect(
            client.mutation(internal.voiceEntry.admitStream, {
                realtime: true,
                threadId,
            })
        ).resolves.not.toMatchObject({ status: "ok" });
        await expect(t.run((ctx) => ctx.db.query("voiceStreamCredits").first())).resolves.toBeNull();
    });

    it("forgets the captures a person named, with or without a thread left", async () => {
        const { t, userId } = await preparedAccount();
        await t.run((ctx) => ctx.db.insert("voiceCaptures", { captureId: "capture-1", reuses: 0, userId }));
        await t.mutation(internal.voiceEntry.forgetUser, { userId });
        await expect(t.run((ctx) => ctx.db.query("voiceCaptures").first())).resolves.toBeNull();
    });

    it("keeps the password account linked until a final sweep drains late rows and the restored mirror", async () => {
        stubUpstream(200);
        const { resume, start, t, userId } = await preparedAccount();
        await start();
        await t.mutation(api.accountDeletion.advance, resume);
        await t.action(api.accountDeletion.eraseBilling, resume);
        await grantPro(t, { userId });
        await t.run(async (ctx) => {
            await ctx.db.insert("enrichmentJobs", {
                categoryTree: [],
                grounded: false,
                income: false,
                localId: "entry",
                name: "Coffee",
                status: "queued",
                userId,
            });
            await ctx.db.insert("mailState", { language: "es", proSentAt: null, userId, welcomedAt: null });
            await ctx.db.insert("captureKeys", { deviceId: device.deviceId, keyHash: "late", userId });
        });
        await t.mutation(api.accountDeletion.advance, resume);
        await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({ phase: "authDeleting" });
        await expect(authRows(t, "user", userId)).resolves.toHaveLength(1);
        await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({ phase: "complete" });
        await expect(authRows(t, "user", userId)).resolves.toHaveLength(0);
        await expect(t.run((ctx) => runEdge(isPro(ctx, userId)))).resolves.toBeFalsy();
        await expect(t.run((ctx) => ctx.db.query("captureKeys").first())).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.query("enrichmentJobs").first())).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.query("mailState").first())).resolves.toBeNull();
    });
});

describe("auth deletion", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it("rolls back a session created after the last auth sweep", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        const signIn = () =>
            t.action(async (ctx) => {
                const auth = await createAuth(ctx).$context;
                return await auth.internalAdapter.createSession(owner.userId);
            });
        await expect(signIn()).resolves.toMatchObject({ userId: owner.userId });
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await expect(signIn()).rejects.toThrow("Account no longer exists");
        await expect(authRows(t, "session", owner.userId)).resolves.toHaveLength(0);
    });

    it("rolls back an OAuth account linked after the last auth sweep", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        const link = () =>
            t.action(async (ctx) => {
                const auth = await createAuth(ctx).$context;
                return await auth.internalAdapter.linkAccount({
                    userId: owner.userId,
                    providerId: "google",
                    accountId: "google-subject",
                });
            });
        await expect(link()).resolves.toMatchObject({ userId: owner.userId });
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await expect(link()).rejects.toThrow("Account no longer exists");
        await expect(authRows(t, "account", owner.userId)).resolves.toHaveLength(0);
    });

    it("revokes an API key minted after the final sweep without returning its secret", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "complete",
        });

        await expect(connectAgent(t, owner.userId)).rejects.toThrow("Not signed in");
        await expect(agentConnections(t, owner.userId)).resolves.toHaveLength(0);
    });

    it.each([true, false])("checks the owner of an exchanged OAuth code (erased: %s)", async (erased) => {
        vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
        stubUpstream(200);
        const { client, resume, start, t, userId } = await preparedAccount();
        const clientId = "test-agent";
        const redirectUri = "https://agent.example/callback";
        const requestId = "request";
        await t.run(async (ctx) => {
            await ctx.runMutation(components.mcp.clients.register, { clientId, redirectUris: [redirectUri] });
            await ctx.runMutation(components.mcp.oauth.createAuthRequest, {
                clientId,
                redirectUri,
                requestId,
                resource: "https://example.convex.site/mcp",
                scopes: ["ledger:read"],
                codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
                ttlMs: 60_000,
            });
        });
        const { redirectUrl } = await client.action(api.mcp.authorize, { requestId, approve: true });
        const code = new URL(redirectUrl ?? "").searchParams.get("code");
        if (erased) {
            await start();
            await t.mutation(api.accountDeletion.advance, resume);
            await t.action(api.accountDeletion.eraseBilling, resume);
            await t.mutation(api.accountDeletion.advance, resume);
            await expect(t.mutation(api.accountDeletion.advance, resume)).resolves.toMatchObject({ phase: "complete" });
        }
        const response = await t.fetch("/mcp/oauth/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: clientId,
                grant_type: "authorization_code",
                redirect_uri: redirectUri,
                code: code ?? "",
                code_verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
            }).toString(),
        });
        expect(response.status).toBe(erased ? 400 : 200);
        await expect(response.json()).resolves.toMatchObject(
            erased ? { error: "invalid_grant" } : { token_type: "Bearer" }
        );
        await expect(agentConnections(t, userId)).resolves.toHaveLength(erased ? 0 : 1);
    });

    it("erases the user, its sessions, its OAuth links and its agent connections, then reports complete", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await linkAppleAccount(t, owner.userId);
        await seedGrants(t, owner.userId, 12);
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "authDeleting",
        });

        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "authDeleting",
        });
        await expect(authRows(t, "user", owner.userId)).resolves.toHaveLength(1);
        await expect(agentConnections(t, owner.userId)).resolves.not.toHaveLength(0);
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "complete",
        });

        await expect(authRows(t, "user", owner.userId)).resolves.toHaveLength(0);
        await expect(authRows(t, "session", owner.userId)).resolves.toHaveLength(0);
        await expect(authRows(t, "account", owner.userId)).resolves.toHaveLength(0);
        await expect(agentConnections(t, owner.userId)).resolves.toHaveLength(0);
        await expect(t.query(api.accountDeletion.poll, { resumeSecret })).resolves.toMatchObject({
            phase: "complete",
        });
    });

    it("schedules revocation of every linked sign-in provider before the account rows go", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await linkAppleAccount(t, owner.userId);
        await linkGoogleAccount(t, owner.userId);
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });

        const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
        const revoked = scheduled.filter(({ name }) => name.includes("revokeProviderToken")).map(({ args }) => args[0]);
        expect(revoked).toHaveLength(2);
        expect(revoked).toContainEqual({ provider: "apple", token: "apple-refresh-token" });
        expect(revoked).toContainEqual({ provider: "google", token: "google-refresh-token" });
    });

    it("revokes a linked Notion token at Notion, since erasing the row alone leaves the access open", async () => {
        const fetchMock = stubUpstream(200);
        vi.stubEnv("NOTION_CLIENT_ID", "notion-client");
        vi.stubEnv("NOTION_CLIENT_SECRET", "notion-secret");
        const { owner, resumeSecret, t } = await purgedJob();
        await linkNotionAccount(t, owner.userId, "notion-live-token");
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        vi.useFakeTimers();
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();

        const revoke = fetchMock.mock.calls.find(([input]) => String(input).endsWith("/v1/oauth/revoke"));
        expect(revoke).toBeDefined();
        const init = revoke?.[1];
        expect(new Headers(init?.headers).get("authorization")).toBe(`Basic ${btoa("notion-client:notion-secret")}`);
        expect(JSON.parse(String(init?.body))).toStrictEqual({ token: "notion-live-token" });
        await expect(authRows(t, "account", owner.userId)).resolves.toHaveLength(0);
    });

    it("clears billing by user ID and merchant website usage by token when deletion completes", async () => {
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        const billing = { key: owner.userId };
        const website = {
            key: await authenticatedAs(t, owner).run(
                async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier
            ),
        };
        const usage = () =>
            t.run(async (ctx) => [
                (await syncLimiter.getValue(ctx, "billing", billing)).ts,
                (await enrichmentLimiter.getValue(ctx, "merchantWebsitePerUser", website)).ts,
            ]);
        await t.run(async (ctx) => {
            await syncLimiter.limit(ctx, "billing", billing);
            await enrichmentLimiter.limit(ctx, "merchantWebsitePerUser", website);
        });
        expect((await usage()).every((ts) => ts > 0)).toBeTruthy();
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "complete",
        });
        await expect(usage()).resolves.toStrictEqual([0, 0]);
    });

    it("purges merchant rules, analytics choices, suggestions, usage counters, voice threads and mail state", async () => {
        stubUpstream(200);
        const t = convexTest(schema, modules);
        mcpTest.register(t);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const usage = new RateLimiter(components.rateLimiter);
        const queue = fixedBurst("enrichmentQueue", false);
        const owner = await seedAuthUser(t);
        await grantPro(t, owner);
        const asOwner = authenticatedAs(t, owner);
        const key = (await asOwner.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier)) ?? "";
        const strangerThread = await t.run(async (ctx) => {
            await ctx.db.insert("analyticsChoices", {
                deviceId: "phone",
                profileId: "personal",
                share: true,
                userId: owner.userId,
            });
            await ctx.db.insert("merchantRules", {
                categoryId: "coffee",
                currency: null,
                descriptor: "SQ *BLUE BOTTLE",
                displayName: "Blue Bottle",
                key: "sq blue bottle",
                userId: owner.userId,
            });
            for (const userId of [owner.userId, "someone-else"]) {
                await ctx.db.insert("emailEntries", {
                    accountId: null,
                    bank: "Banesco",
                    date: 1,
                    elsewhere: false,
                    fee: 0,
                    key: "message",
                    kind: "out",
                    localId: "entry",
                    localTime: null,
                    money: { amount: 5, currency: "USD" },
                    origin: "filed",
                    otherId: null,
                    person: false,
                    received: null,
                    reference: "778812",
                    toSelf: null,
                    trust: "verified",
                    userId,
                });
            }
            await ctx.db.insert("enrichmentJobs", {
                categoryTree: [],
                grounded: false,
                income: false,
                localId: "entry",
                name: "Blue Bottle",
                status: "queued",
                userId: owner.userId,
            });
            await ctx.db.insert("mailState", {
                language: "es",
                notices: [],
                proSentAt: 1,
                userId: owner.userId,
                welcomedAt: 1,
            });
            await usage.limit(ctx, "capturesFree", { config: FREE_CAPTURE_CONFIG, count: 3, key });
            await usage.limit(ctx, "enrichmentQueue", { config: queue, count: 3, key: owner.userId });
            for (const turns of [2, 1]) {
                const threadId = await ctx.db.insert("voiceThreads", { userId: key });
                for (let order = 0; order < turns; order += 1) {
                    await ctx.db.insert("voiceTurns", { order, said: "twenty at netflix", threadId });
                }
            }
            const stranger = await ctx.db.insert("voiceThreads", { userId: `${key}-someone-else` });
            await ctx.db.insert("voiceTurns", { order: 0, said: "five for coffee", threadId: stranger });
            return stranger;
        });

        const { resumeSecret } = await asOwner.mutation(api.accountDeletion.prepare, {});
        await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "purged",
        });
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await t.mutation(api.accountDeletion.advance, { resumeSecret });
        vi.useFakeTimers();
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "complete",
        });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        vi.useRealTimers();

        await expect(t.run((ctx) => ctx.db.query("merchantRules").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("emailEntries").collect())).resolves.toMatchObject([
            { userId: "someone-else" },
        ]);
        await expect(t.run((ctx) => ctx.db.query("analyticsChoices").collect())).resolves.toHaveLength(0);
        await expect(t.run(async (ctx) => await ctx.db.query("enrichmentJobs").collect())).resolves.toHaveLength(0);
        await expect(t.run(async (ctx) => await ctx.db.query("mailState").collect())).resolves.toHaveLength(0);
        await expect(
            t.run(async (ctx) => await usage.getValue(ctx, "capturesFree", { config: FREE_CAPTURE_CONFIG, key }))
        ).resolves.toMatchObject({ value: FREE_CAPTURE_CONFIG.rate });
        await expect(
            t.run(async (ctx) => await usage.getValue(ctx, "enrichmentQueue", { config: queue, key: owner.userId }))
        ).resolves.toMatchObject({ value: queue.capacity });
        await expect(t.run(async (ctx) => await ctx.db.query("voiceThreads").collect())).resolves.toMatchObject([
            { _id: strangerThread },
        ]);
        await expect(t.run(async (ctx) => await ctx.db.query("voiceTurns").collect())).resolves.toMatchObject([
            { threadId: strangerThread },
        ]);
        await expect(
            t.run(async (ctx) => await ctx.db.query("accountDeletionJobs").first())
        ).resolves.not.toHaveProperty("tokenIdentifier");
    });
});

describe("finishing a deletion its phone abandoned", () => {
    const HOUR = 60 * 60 * 1000;

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    async function jobFor(t: TestConvex<typeof schema>, resumeSecret: string) {
        const secretHash = await runEdge(sha256Hex(resumeSecret));
        return await t.run(async (ctx) => {
            const row = await ctx.db
                .query("accountDeletionJobs")
                .withIndex("by_secretHash", (q) => q.eq("secretHash", secretHash))
                .unique();
            if (!row) {
                throw new Error("job not found");
            }
            return row;
        });
    }

    async function expireBy(t: TestConvex<typeof schema>, resumeSecret: string, ago: number) {
        const { _id } = await jobFor(t, resumeSecret);
        await t.run((ctx) => ctx.db.patch(_id, { expiresAt: Date.now() - ago }));
    }

    async function signIn(t: TestConvex<typeof schema>, userId: string) {
        const now = Date.now();
        await t.run((ctx) =>
            ctx.runMutation(components.betterAuth.adapter.create, {
                input: {
                    data: { createdAt: now, expiresAt: UNEXPIRED, token: "kept-session", updatedAt: now, userId },
                    model: "session",
                },
            })
        );
    }

    async function runFinisher(t: TestConvex<typeof schema>) {
        await t.mutation(internal.accountDeletion.finishAbandoned, {});
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        // The cron's own cadence.
        vi.advanceTimersByTime(HOUR);
    }

    const postHogErasures = (fetchMock: ReturnType<typeof stubUpstream>) =>
        fetchMock.mock.calls.filter(([input]) => String(input).includes("/persons/bulk_delete/")).length;

    it.each([
        ["billingErased", 0],
        ["authDeleting", 1],
    ])("finishes a job left at %s, with its sessions, and erases PostHog once more", async (phase, advances) => {
        vi.useFakeTimers();
        const fetchMock = stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        for (let n = 0; n < advances; n += 1) {
            await t.mutation(api.accountDeletion.advance, { resumeSecret });
        }
        await expect(jobFor(t, resumeSecret)).resolves.toMatchObject({ phase });
        await signIn(t, owner.userId);
        await linkAppleAccount(t, owner.userId);
        await expireBy(t, resumeSecret, 49 * HOUR);
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        const erasedBefore = postHogErasures(fetchMock);

        await runFinisher(t);

        await expect(jobFor(t, resumeSecret)).resolves.toMatchObject({ phase: "complete", userId: null });
        await expect(authRows(t, "user", owner.userId)).resolves.toHaveLength(0);
        await expect(authRows(t, "session", owner.userId)).resolves.toHaveLength(0);
        await expect(authRows(t, "account", owner.userId)).resolves.toHaveLength(0);
        expect(postHogErasures(fetchMock)).toBeGreaterThan(erasedBefore);
    });

    it("never advances a prepared job, however old, since its owner never confirmed", async () => {
        vi.useFakeTimers();
        const { resume, t, userId } = await preparedAccount();
        await expireBy(t, resume.resumeSecret, 30 * 24 * HOUR);

        await runFinisher(t);

        await expect(jobFor(t, resume.resumeSecret)).resolves.toMatchObject({ phase: "prepared", userId });
        await expect(authRows(t, "user", userId)).resolves.toHaveLength(1);
    });

    it("leaves a job inside the grace window to the phone that may still be stepping through it", async () => {
        vi.useFakeTimers();
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await expireBy(t, resumeSecret, 22 * HOUR);

        await runFinisher(t);

        const { _id: jobId } = await jobFor(t, resumeSecret);
        await t.action(internal.accountDeletion.finishJob, { jobId });

        await expect(jobFor(t, resumeSecret)).resolves.toMatchObject({ phase: "billingErased" });
        await expect(authRows(t, "user", owner.userId)).resolves.toHaveLength(1);
    });

    it("leaves a job to the run that already started on it", async () => {
        vi.useFakeTimers();
        stubUpstream(200);
        const { owner, resumeSecret, t } = await purgedJob();
        await t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await expireBy(t, resumeSecret, 49 * HOUR);
        const { _id: jobId } = await jobFor(t, resumeSecret);
        await t.run((ctx) => ctx.db.patch(jobId, { finishStartedAt: Date.now() }));

        await t.action(internal.accountDeletion.finishJob, { jobId });

        await expect(jobFor(t, resumeSecret)).resolves.toMatchObject({ phase: "billingErased" });
        await expect(authRows(t, "user", owner.userId)).resolves.toHaveLength(1);
    });

    it("alerts once, without the user's id, for a job that still can't finish, retrying a send that failed", async () => {
        vi.useFakeTimers();
        vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
        let captures = 0;
        const fetchMock = vi.fn(async (input: URL, _init?: RequestInit) => {
            if (!String(input).includes("/i/v0/e/")) {
                return Response.json({}, { status: 500 });
            }
            captures += 1;
            return Response.json({}, { status: captures === 1 ? 503 : 200 });
        });
        vi.stubGlobal("fetch", fetchMock);
        const { resumeSecret, t } = await purgedJob();
        await expireBy(t, resumeSecret, 49 * HOUR);

        await runFinisher(t);
        await runFinisher(t);
        await runFinisher(t);

        const alerts = fetchMock.mock.calls
            .filter(([input]) => String(input).includes("/i/v0/e/"))
            .map(([, init]) => JSON.parse(String(init?.body)))
            .filter(({ event }) => event === "account_deletion_stuck")
            .map(({ distinct_id, properties }) => ({ distinct_id, properties }));
        const alert = {
            distinct_id: "outlayr-backend",
            properties: { $process_person_profile: false, phase: "purged", provider: "appleServerRevoked" },
        };
        // The first send answered 503, so the next run sends it again; once delivered, no more.
        expect(alerts).toStrictEqual([alert, alert]);
        await expect(jobFor(t, resumeSecret)).resolves.toMatchObject({ phase: "purged" });
    });

    /** Holds every PostHog erasure until released, counting how many are in flight at once. */
    function gatePostHogErasures() {
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        let reached = () => {};
        const hit = new Promise<void>((resolve) => {
            reached = resolve;
        });
        const counts = { erasures: 0, inFlight: 0, mostInFlight: 0 };
        vi.stubGlobal("fetch", async (input: URL) => {
            if (String(input).includes("/persons/bulk_delete/")) {
                counts.erasures += 1;
                counts.inFlight += 1;
                counts.mostInFlight = Math.max(counts.mostInFlight, counts.inFlight);
                reached();
                await gate;
                counts.inFlight -= 1;
            }
            return Response.json({ deletion_errors: [] });
        });
        return { counts, hit, release };
    }

    it("lets only one of the phone and the finisher erase billing when both reach it", async () => {
        vi.useFakeTimers();
        const { counts, hit, release } = gatePostHogErasures();
        const { resumeSecret, t } = await purgedJob();
        await expireBy(t, resumeSecret, 49 * HOUR);
        const { _id: jobId } = await jobFor(t, resumeSecret);

        const phone = t.action(api.accountDeletion.eraseBilling, { resumeSecret });
        await hit;
        const timers = vi.getTimerCount();
        const finisher = t.action(internal.accountDeletion.finishJob, { jobId });
        // Its only new timer is the wait on the phone's claim.
        await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(timers));
        release();
        await expect(phone).resolves.toMatchObject({ phase: "billingErased" });
        vi.advanceTimersByTime(2000);
        await finisher;

        await expect(jobFor(t, resumeSecret)).resolves.toMatchObject({ phase: "complete" });
        expect(counts.erasures).toBe(1);
    });

    it("never erases one account's billing from two of its jobs at once", async () => {
        vi.useFakeTimers();
        const { counts, hit, release } = gatePostHogErasures();
        const t = convexTest(schema, modules);
        mcpTest.register(t);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const owner = await seedAuthUser(t);
        const client = authenticatedAs(t, owner);
        // Two phones that each prepared before either confirmed hold separate jobs.
        const first = await client.mutation(api.accountDeletion.prepare, {});
        const second = await client.mutation(api.accountDeletion.prepare, {});
        for (const { resumeSecret } of [first, second]) {
            await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
            await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
                phase: "purged",
            });
        }

        const firstRun = t.action(api.accountDeletion.eraseBilling, { resumeSecret: first.resumeSecret });
        await hit;
        const timers = vi.getTimerCount();
        const secondRun = t.action(api.accountDeletion.eraseBilling, { resumeSecret: second.resumeSecret });
        await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(timers));
        release();
        await expect(firstRun).resolves.toMatchObject({ phase: "billingErased" });
        vi.advanceTimersByTime(2000);
        await expect(secondRun).resolves.toMatchObject({ phase: "billingErased" });

        expect(counts.mostInFlight).toBe(1);
    });
});
