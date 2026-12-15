/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vite-plus/test";

import schema from "../convex/schema";
import { seedAuthUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");
const relayKey = "test-relay-secret";
const message = `ArgumentValidationError: Invalid entry

Object: {"email":"person@example.com","amount":321.45,"url":"https://example.com/?token=secret"}
Validator: v.object(...)`;
const exception = (distinct_id: string, value = message) => ({
    distinct_id,
    event: "$exception",
    properties: {
        $exception_list: [{ type: "Error", value }],
        $exception_values: [value],
        $lib: "convex",
        convex_request_id: "request",
    },
    timestamp: "2026-12-01T12:00:00Z",
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

function setup() {
    vi.useFakeTimers();
    vi.stubEnv("POSTHOG_ERROR_RELAY_KEY", relayKey);
    vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
    vi.stubEnv("POSTHOG_REGION", "eu");
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        sent.push(String(init.body));
        return new Response(null, { status: String(url) === "https://eu.i.posthog.com/i/v0/e/" ? 200 : 404 });
    });
    const t = convexTest(schema, modules);
    const post = (path: string, body: unknown) => t.fetch(path, { body: JSON.stringify(body), method: "POST" });
    return { post, sent, t };
}

test("the relay refuses missing and wrong secrets and verifies the stream without contacting PostHog", async () => {
    const { post, sent } = setup();
    const verification = { distinct_id: "convex-verification" };
    for (const api_key of [undefined, "test-relay-secrex"]) {
        expect((await post("/decide?v=3", { ...verification, api_key })).status).toBe(401);
        expect((await post("/i/v0/e/", { api_key, batch: [exception("issuer|account")] })).status).toBe(401);
    }
    expect((await post("/decide?v=3", { ...verification, api_key: relayKey })).status).toBe(200);
    expect(sent).toStrictEqual([]);
});

test("only unanimous crash consent links an account and each other exception gets a fresh anonymous id", async () => {
    const { post, sent, t } = setup();
    const { userId: allowed } = await seedAuthUser(t);
    await t.run(async (ctx) => {
        for (const userId of [allowed, "vetoed", "legacy"]) {
            const row = { profileId: "home", share: false, userId };
            await ctx.db.insert("analyticsChoices", { ...row, crash: true, deviceId: "phone" });
            const tablet = { ...row, deviceId: "tablet" };
            await ctx.db.insert(
                "analyticsChoices",
                userId === "legacy" ? tablet : { ...tablet, crash: userId === allowed }
            );
        }
    });
    const batch = [
        `issuer|part|${allowed}`,
        "issuer|vetoed",
        "issuer|legacy",
        "issuer|vetoed",
        "issuer|missing",
        "deployment",
    ].map((id) => exception(id));
    expect((await post("/i/v0/e/", { api_key: relayKey, batch })).status).toBe(200);

    const body = sent.join("");
    expect(body).not.toMatch(/issuer|vetoed|legacy|missing|deployment/);
    expect(body).not.toMatch(/person@example|321\.45|token=secret|Validator:/);
    const uuid = /[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/g;
    expect(new Set(body.match(uuid)).size).toBe(batch.length - 1);
    const clean = exception(allowed, "ArgumentValidationError: Invalid entry");
    expect(JSON.parse(body)).toStrictEqual({
        api_key: "phc_test",
        batch: [
            clean,
            ...batch.slice(1).map(() => ({
                ...clean,
                distinct_id: expect.stringMatching(uuid),
                properties: { ...clean.properties, $process_person_profile: false },
            })),
        ],
    });
});

test("only diagnostic fields survive a mixed batch, with both copies of each message scrubbed", async () => {
    const { post, sent } = setup();
    const documentId = "k5".repeat(16);
    const value = `Failed for foo+bar@example.com and ${"b".repeat(32)}@example.com on ${documentId} at https://example.com/a?token=secret https://example.com/b#secret`;
    const event = exception("deployment", value);
    const frame = { filename: "app.ts", function: "save", lineno: 12, colno: null, in_app: true };
    const invalid = { ...event, properties: { $exception_list: [{ type: "Error", value: { secret: true } }] } };
    const batch = [
        invalid,
        {
            ...event,
            extra_secret: "secret",
            properties: {
                ...event.properties,
                extra_secret: "secret",
                $exception_list: [
                    {
                        type: "Error",
                        value,
                        extra_secret: "secret",
                        mechanism: { type: "generic", handled: false, data: "secret" },
                        stacktrace: { type: "raw", extra_secret: "secret", frames: [{ ...frame, vars: "secret" }] },
                    },
                ],
                $exception_values: [value, `${"a".repeat(300)}secret`],
            },
        },
    ];
    expect((await post("/i/v0/e/", { api_key: relayKey, batch })).status).toBe(200);
    const body = sent.join("");
    expect(body).not.toMatch(/secret|foo|bar|example\.com/);
    expect(body).not.toContain(documentId);
    const clean = "Failed for [email] and [email] on [id] at [url] [url]";
    expect(JSON.parse(body)).toMatchObject({
        batch: [
            {
                properties: {
                    $exception_list: [
                        {
                            type: "Error",
                            value: clean,
                            mechanism: { type: "generic", handled: false },
                            stacktrace: { type: "raw", frames: [frame] },
                        },
                    ],
                    $exception_values: [clean, "a".repeat(300)],
                },
            },
        ],
    });
});

test("a user beyond the choice budget stays anonymous even when every row opts in", async () => {
    const { post, sent, t } = setup();
    const userId = "oversized";
    await t.run(async (ctx) => {
        for (let i = 0; i < 51; i += 1) {
            await ctx.db.insert("analyticsChoices", {
                userId,
                profileId: "home",
                deviceId: String(i),
                crash: true,
                share: false,
            });
        }
    });
    expect((await post("/i/v0/e/", { api_key: relayKey, batch: [exception(`issuer|${userId}`)] })).status).toBe(200);
    expect(sent.join("")).not.toContain(userId);
    expect(JSON.parse(sent.join(""))).toMatchObject({ batch: [{ properties: { $process_person_profile: false } }] });
});

async function linkedAccount() {
    const { post, t } = setup();
    const { userId } = await seedAuthUser(t);
    await t.run((ctx) =>
        ctx.db.insert("analyticsChoices", {
            userId,
            profileId: "home",
            deviceId: "phone",
            crash: true,
            share: false,
        })
    );
    const send = () => post("/i/v0/e/", { api_key: relayKey, batch: [exception(`issuer|${userId}`)] });
    const erasures = async () => {
        const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
        return scheduled.filter(({ name }) => name.includes("eraseLateWrites"));
    };
    return { erasures, send, t, userId };
}

test("deletion during a linked send schedules immediate and follow-up erasure", async () => {
    const { erasures, send, t, userId } = await linkedAccount();
    vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
        expect(JSON.parse(String(init.body))).toMatchObject({ batch: [{ distinct_id: userId }] });
        await t.run((ctx) =>
            ctx.db.insert("accountDeletionJobs", {
                errorCode: null,
                expiresAt: Date.now() + 60_000,
                googleReceiptChallengeHash: null,
                googleReceiptDigest: null,
                phase: "providersRevoked",
                provider: "credentialOnly",
                secretHash: "hash",
                userId,
            })
        );
        return new Response(null);
    });
    expect((await send()).status).toBe(200);
    await expect(erasures()).resolves.toMatchObject([
        { args: [{ userId }], scheduledTime: Date.now() },
        { args: [{ userId }], scheduledTime: Date.now() + 15 * 60_000 },
    ]);
});

test.each(["network failure", "HTTP 500"])(
    "a linked %s schedules a recheck even while the account is live",
    async (failure) => {
        const { erasures, send, userId } = await linkedAccount();
        vi.stubGlobal("fetch", async () => {
            if (failure === "network failure") {
                throw new TypeError("connection lost");
            }
            return new Response(null, { status: 500 });
        });
        expect((await send()).status).toBe(502);
        await expect(erasures()).resolves.toMatchObject([
            { args: [{ userId }], scheduledTime: Date.now() + 15 * 60_000 },
        ]);
    }
);
