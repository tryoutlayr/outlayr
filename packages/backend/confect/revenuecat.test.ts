/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import workpoolTest from "@convex-dev/workpool/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, test, vi } from "vite-plus/test";

import { api, components, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { runEdge } from "./lib/runEdge";
import { isPro, revenuecat } from "./revenuecat";
import { authenticatedAs, grantPro, seedAuthUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");

const WEBHOOK_PATH = "/webhooks/revenuecat";

function initialPurchase(appUserId: string, overrides?: { environment?: string; store?: string }) {
    const now = Date.now();
    return {
        api_version: "1.0",
        event: {
            app_user_id: appUserId,
            entitlement_ids: ["pro"],
            environment: overrides?.environment ?? "SANDBOX",
            event_timestamp_ms: now,
            expiration_at_ms: now + 86_400_000,
            id: `evt-${appUserId}`,
            original_transaction_id: `otx-${appUserId}`,
            period_type: "NORMAL",
            product_id: "com.tryoutlayr.app.pro.monthly",
            purchased_at_ms: now,
            store: overrides?.store ?? "APP_STORE",
            transaction_id: `tx-${appUserId}`,
            type: "INITIAL_PURCHASE",
        },
    };
}

describe("webhook route", () => {
    it.each(["purchase", "live alias", "redemption"])(
        "leaves no mirror or webhook payload for an erased user (%s)",
        async (kind) => {
            const t = convexTest(schema, modules);
            rateLimiterTest.register(t);
            revenuecatTest.register(t);
            const { userId: appUserId } = await seedAuthUser(t);
            const other = await seedAuthUser(t);
            await t.run((ctx) =>
                ctx.runMutation(components.betterAuth.adapter.deleteOne, {
                    input: { model: "user", where: [{ field: "_id", operator: "eq", value: appUserId }] },
                })
            );
            const { event } = initialPurchase(appUserId);
            const payload =
                kind === "redemption"
                    ? {
                          ...event,
                          type: "PURCHASE_REDEEMED",
                          app_user_id: other.userId,
                          redeemed_by: [appUserId],
                          redeemed_from: [other.userId],
                      }
                    : { ...event, aliases: kind === "live alias" ? [other.userId] : ["$RCAnonymousID:test"] };
            const response = await t.fetch(WEBHOOK_PATH, {
                body: JSON.stringify({ event: payload }),
                headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
                method: "POST",
            });
            expect(response.status).toBe(200);
            await expect(t.run((ctx) => revenuecat.getCustomer(ctx, { appUserId }))).resolves.toBeNull();
            await expect(t.run((ctx) => runEdge(isPro(ctx, appUserId)))).resolves.toBeFalsy();
            await expect(
                t.run((ctx) => ctx.runQuery(components.revenuecat.webhookEvents.listByUser, { appUserId }))
            ).resolves.toHaveLength(0);
        }
    );

    it("rejects a delivery without the shared secret and mirrors nothing", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);

        const response = await t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify(initialPurchase(identity.userId)),
            headers: { Authorization: "Bearer not-the-secret" },
            method: "POST",
        });

        expect(response.status).toBe(401);
        await expect(t.run((ctx) => runEdge(isPro(ctx, identity.userId)))).resolves.toBeFalsy();
    });

    it("an authorised INITIAL_PURCHASE makes the user Pro", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        const other = await seedAuthUser(t);

        const response = await t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify(initialPurchase(identity.userId)),
            headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
            method: "POST",
        });

        expect(response.status).toBe(200);
        await expect(t.run((ctx) => runEdge(isPro(ctx, identity.userId)))).resolves.toBeTruthy();
        await expect(t.run((ctx) => runEdge(isPro(ctx, other.userId)))).resolves.toBeFalsy();
    });
});

describe("the plan in PostHog", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    // A purchase in production also mails the receipt, so the pools the app mounts have to exist here.
    const planTest = () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        workpoolTest.register(t, "emailPool");
        return t;
    };

    const stubPostHog = () => {
        // Subscription events go to the same endpoint; these tests follow the plan's $set only.
        const captures: { body: unknown; url: string }[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: URL, init?: RequestInit) => {
                if (!String(input).includes("/i/v0/e/")) {
                    return Response.json({ errors: [], success: true });
                }
                const body: unknown = JSON.parse(String(init?.body));
                if (typeof body === "object" && body !== null && "event" in body && body.event === "$set") {
                    captures.push({ body, url: String(input) });
                }
                return Response.json({ status: 1 });
            })
        );
        return captures;
    };

    const stripePurchaseFromSharingUser = async () => {
        vi.useFakeTimers();
        const t = planTest();
        const identity = await seedAuthUser(t);
        await authenticatedAs(t, identity).mutation(api.analyticsChoices.set, {
            deviceId: "device-1",
            profileId: "profile-1",
            share: true,
        });
        vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
        const captures = stubPostHog();

        const purchase = initialPurchase(identity.userId, { environment: "PRODUCTION", store: "STRIPE" });
        const response = await t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify(purchase),
            headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
            method: "POST",
        });
        // Drain the purchase hooks without advancing to tomorrow's plan check.
        await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
        expect(response.status).toBe(200);
        return { captures, purchase, t, userId: identity.userId };
    };

    it("carries a Stripe purchase to the person once a device shares analytics", async () => {
        const { captures, userId } = await stripePurchaseFromSharingUser();

        expect(captures).toHaveLength(1);
        expect(captures[0]?.body).toMatchObject({
            distinct_id: userId,
            event: "$set",
            properties: { $set: { plan: "pro", pro_source: "stripe" } },
        });
    });

    it("clears Pro after the original expiry even without another webhook", async () => {
        const { captures, purchase, t } = await stripePurchaseFromSharingUser();

        vi.advanceTimersByTime(purchase.event.expiration_at_ms - Date.now() + 5 * 60_000);
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        expect(captures.at(-1)?.body).toMatchObject({
            properties: { $set: { plan: "free" }, $unset: expect.arrayContaining(["pro_source"]) },
        });
        await expect(t.run((ctx) => ctx.db.query("planChecks").unique())).resolves.toBeNull();
    });

    it("keeps one pending check when a second report sees the same expiry", async () => {
        const { t, userId } = await stripePurchaseFromSharingUser();
        const check = await t.run((ctx) => ctx.db.query("planChecks").unique());

        await t.action(internal.revenuecat.reportPlan, { appUserId: userId });

        const pending = await t.run(async (ctx) =>
            (await ctx.db.system.query("_scheduled_functions").collect()).filter(
                (job) => job.state.kind === "pending" && job.name.includes("reportPlan")
            )
        );
        expect(pending.map((job) => job._id)).toStrictEqual([check?.scheduledId]);
    });

    it("reports a renewal at the old expiry and checks again at the new one", async () => {
        const { captures, purchase, t, userId } = await stripePurchaseFromSharingUser();
        const renewedUntil = purchase.event.expiration_at_ms + 86_400_000;
        const response = await t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify({
                ...purchase,
                event: {
                    ...purchase.event,
                    event_timestamp_ms: Date.now(),
                    expiration_at_ms: renewedUntil,
                    id: `evt-renewed-${userId}`,
                    transaction_id: `tx-renewed-${userId}`,
                    type: "RENEWAL",
                },
            }),
            headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
            method: "POST",
        });
        expect(response.status).toBe(200);

        vi.advanceTimersByTime(purchase.event.expiration_at_ms - Date.now() + 5 * 60_000);
        await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
        expect(captures.at(-1)?.body).toMatchObject({
            properties: { $set: { plan: "pro", pro_expires_at: new Date(renewedUntil).toISOString() } },
        });

        await t.finishAllScheduledFunctions(vi.runAllTimers);
        expect(captures.at(-1)?.body).toMatchObject({ properties: { $set: { plan: "free" } } });
    });

    it("suppresses a plan report once deletion starts even before the analytics choices are purged", async () => {
        const { t, userId } = await stripePurchaseFromSharingUser();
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

        await expect(t.query(internal.revenuecat.planReport, { appUserId: userId })).resolves.toBeNull();
    });

    it("unsets the old plan when EXPIRATION arrives after the original expiry", async () => {
        const { captures, purchase, t, userId } = await stripePurchaseFromSharingUser();
        vi.advanceTimersByTime(purchase.event.expiration_at_ms - Date.now() + 1000);

        const response = await t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify({
                ...purchase,
                event: {
                    ...purchase.event,
                    event_timestamp_ms: Date.now(),
                    expiration_reason: "UNSUBSCRIBE",
                    id: `evt-expired-${userId}`,
                    type: "EXPIRATION",
                },
            }),
            headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
            method: "POST",
        });
        expect(response.status).toBe(200);
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        expect(captures.at(-1)?.body).toMatchObject({
            properties: { $set: { plan: "free" }, $unset: expect.arrayContaining(["pro_source", "pro_expires_at"]) },
        });
    });

    it("sends nothing while a second device withholds analytics", async () => {
        vi.useFakeTimers();
        const t = planTest();
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        await asUser.mutation(api.analyticsChoices.set, {
            deviceId: "device-1",
            profileId: "profile-1",
            share: true,
        });
        await asUser.mutation(api.analyticsChoices.set, {
            deviceId: "device-2",
            profileId: "profile-2",
            share: false,
        });
        vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
        const captures = stubPostHog();

        await t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify(initialPurchase(identity.userId, { environment: "PRODUCTION", store: "STRIPE" })),
            headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
            method: "POST",
        });
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        expect(captures).toStrictEqual([]);
    });
});

type WebhookEvent = ReturnType<typeof initialPurchase>["event"] & Readonly<Record<string, unknown>>;

describe("subscription events in PostHog", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    const deliver = (t: ReturnType<typeof convexTest>, event: WebhookEvent) =>
        t.fetch(WEBHOOK_PATH, {
            body: JSON.stringify({ api_version: "1.0", event }),
            headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
            method: "POST",
        });

    const sharingUser = async () => {
        vi.useFakeTimers();
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        workpoolTest.register(t, "emailPool");
        const identity = await seedAuthUser(t);
        await authenticatedAs(t, identity).mutation(api.analyticsChoices.set, {
            deviceId: "device-1",
            profileId: "profile-1",
            share: true,
        });
        vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
        const captures: { event: string; properties: Record<string, unknown>; uuid?: string }[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: URL, init?: RequestInit) => {
                if (String(input).includes("/i/v0/e/")) {
                    captures.push(JSON.parse(String(init?.body)));
                }
                if (String(input).endsWith("/v1/prices/price_web_banking_annual")) {
                    return Response.json({
                        currency: "usd",
                        lookup_key: "v2_pro_banking_annual_usd_5699",
                        unit_amount: 5699,
                    });
                }
                return Response.json({ status: 1 });
            })
        );
        const trial = {
            ...initialPurchase(identity.userId, { environment: "PRODUCTION" }).event,
            country_code: "CA",
            expiration_at_ms: Date.now() + 14 * 86_400_000,
            id: `evt-trial-${identity.userId}`,
            period_type: "TRIAL",
            price: 0,
            product_id: "com.tryoutlayr.app.pro.v2.annual.trial14d",
        };
        const drain = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
        const subscriptionCaptures = () => captures.filter(({ event }) => event.startsWith("subscription_"));
        return { deliver: (event: WebhookEvent) => deliver(t, event), drain, subscriptionCaptures, trial };
    };

    it("counts a retried delivery of one RevenueCat event once", async () => {
        const user = await sharingUser();

        await user.deliver(user.trial);
        await user.drain();
        await user.deliver(user.trial);
        await user.drain();

        const sent = user.subscriptionCaptures();
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({
            event: "subscription_trial_started",
            properties: {
                $insert_id: user.trial.id,
                country_code: "CA",
                period: "annual",
                store: "app_store",
                tier: "pro",
                trial_days: 14,
            },
        });
        expect(sent[0]?.uuid).toMatch(/^[0-9a-f-]{36}$/u);
    });

    it("names a web renewal's plan from its Stripe price, which RevenueCat reports instead of a product", async () => {
        const user = await sharingUser();
        vi.stubEnv("STRIPE_SECRET_KEY", "sk_test");

        await user.deliver({
            ...user.trial,
            period_type: "NORMAL",
            price: 56.99,
            product_id: "price_web_banking_annual",
            store: "STRIPE",
            type: "RENEWAL",
        });
        await user.drain();

        expect(user.subscriptionCaptures()).toMatchObject([
            {
                event: "subscription_renewed",
                properties: { period: "annual", price_usd: 56.99, store: "stripe", tier: "pro_banking" },
            },
        ]);
    });

    it("reports a trial whose first charge failed with the length it was sold at, not the grace period's", async () => {
        const user = await sharingUser();
        await user.deliver(user.trial);
        await user.drain();

        await user.deliver({
            ...user.trial,
            expiration_at_ms: user.trial.expiration_at_ms + 7 * 86_400_000,
            id: `${user.trial.id}-billing`,
            type: "BILLING_ISSUE",
        });
        await user.drain();

        expect(user.subscriptionCaptures().at(-1)).toMatchObject({
            event: "subscription_billing_issue",
            properties: { period_type: "trial", trial_days: 14 },
        });
    });

    it("names the plan a web subscriber moves to, which Stripe reports only by price", async () => {
        const user = await sharingUser();
        vi.stubEnv("STRIPE_SECRET_KEY", "sk_test");

        await user.deliver({
            ...user.trial,
            new_price_id: "price_web_banking_annual",
            period_type: "NORMAL",
            product_id: "outlayr_v2_pro_monthly",
            store: "STRIPE",
            type: "PRODUCT_CHANGE",
        });
        await user.drain();

        expect(user.subscriptionCaptures()).toMatchObject([
            {
                event: "subscription_product_changed",
                properties: { new_period: "annual", new_tier: "pro_banking", period: "monthly", tier: "pro" },
            },
        ]);
    });

    it("gives a conversion the trial length of the purchase it converts", async () => {
        const user = await sharingUser();
        await user.deliver(user.trial);
        await user.drain();

        await user.deliver({
            ...user.trial,
            event_timestamp_ms: user.trial.expiration_at_ms,
            expiration_at_ms: user.trial.expiration_at_ms + 365 * 86_400_000,
            id: `${user.trial.id}-converted`,
            is_trial_conversion: true,
            period_type: "NORMAL",
            price: 34.99,
            purchased_at_ms: user.trial.expiration_at_ms,
            transaction_id: `${user.trial.transaction_id}-2`,
            type: "RENEWAL",
        });
        await user.drain();

        expect(user.subscriptionCaptures().at(-1)).toMatchObject({
            event: "subscription_trial_converted",
            properties: { price_usd: 34.99, trial_days: 14 },
        });
    });
});

describe("PRO_ACCOUNTS on a deployment without RevenueCat", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    const setup = () => {
        const t = convexTest(schema, modules);
        revenuecatTest.register(t);
        const pro = (userId: string) => t.run((ctx) => runEdge(isPro(ctx, userId)));
        return { pro, t };
    };

    it("grants Pro to listed emails only once they are verified", async () => {
        const { pro, t } = setup();
        const ana = await seedAuthUser(t, { email: "ana@example.com" });
        const ben = await seedAuthUser(t);
        const impostor = await t.run(async (ctx) => {
            const user = await ctx.runMutation(components.betterAuth.adapter.create, {
                input: {
                    data: { createdAt: 0, email: "luis@example.com", emailVerified: false, name: "", updatedAt: 0 },
                    model: "user",
                },
            });
            return String(user._id);
        });
        vi.stubEnv("PRO_ACCOUNTS", " Ana@Example.com, luis@example.com ");

        await expect(pro(ana.userId)).resolves.toBeTruthy();
        await expect(pro(ben.userId)).resolves.toBeFalsy();
        await expect(pro(impostor)).resolves.toBeFalsy();
    });

    it("grants Pro to every account with all", async () => {
        const { pro, t } = setup();
        const ana = await seedAuthUser(t);
        await expect(pro(ana.userId)).resolves.toBeFalsy();

        vi.stubEnv("PRO_ACCOUNTS", "all");

        await expect(pro(ana.userId)).resolves.toBeTruthy();
    });
});

describe("syncFromStore", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("mirrors the store's answer so a fresh purchase does not wait for the webhook", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        const now = Date.now();
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json({
                    subscriber: {
                        entitlements: {
                            pro: {
                                expires_date: new Date(now + 86_400_000).toISOString(),
                                product_identifier: "com.tryoutlayr.app.pro.monthly",
                                purchase_date: new Date(now).toISOString(),
                            },
                        },
                    },
                })
            )
        );

        await expect(authenticatedAs(t, identity).action(api.revenuecat.syncFromStore, {})).resolves.toBeTruthy();
        await expect(t.run((ctx) => runEdge(isPro(ctx, identity.userId)))).resolves.toBeTruthy();
    });

    it("mirrors a subscriber carrying RevenueCat's reserved $ attributes", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        const now = Date.now();
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json({
                    subscriber: {
                        entitlements: {
                            pro: {
                                expires_date: new Date(now + 86_400_000).toISOString(),
                                product_identifier: "com.tryoutlayr.app.pro.monthly",
                                purchase_date: new Date(now).toISOString(),
                            },
                        },
                        subscriber_attributes: { $attConsentStatus: { updated_at_ms: now, value: "authorized" } },
                    },
                })
            )
        );

        await expect(authenticatedAs(t, identity).action(api.revenuecat.syncFromStore, {})).resolves.toBeTruthy();
    });

    it("mirrors nothing when the store call fails, and stays false", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(null, { status: 500 }))
        );

        await expect(authenticatedAs(t, identity).action(api.revenuecat.syncFromStore, {})).resolves.toBeFalsy();
        await expect(t.run((ctx) => runEdge(isPro(ctx, identity.userId)))).resolves.toBeFalsy();
    });

    it("a token whose session is gone mirrors nothing, even with a valid subject", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);

        const revoked = t.withIdentity({ sessionId: "session-no-longer-exists", subject: identity.subject });
        await expect(revoked.action(api.revenuecat.syncFromStore, {})).resolves.toBeFalsy();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("an unauthenticated caller mirrors nothing", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);

        await expect(t.action(api.revenuecat.syncFromStore, {})).resolves.toBeFalsy();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

test("falls back to the mirrored entitlement when the store cannot be reached", async () => {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    const identity = await seedAuthUser(t);
    await grantPro(t, identity);
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(null, { status: 500 }))
    );

    await expect(authenticatedAs(t, identity).action(api.revenuecat.syncFromStore, {})).resolves.toBeTruthy();

    vi.unstubAllGlobals();
});

test("lets the store remove an entitlement the mirror still holds", async () => {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    const identity = await seedAuthUser(t);
    await grantPro(t, identity);
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ subscriber: { entitlements: {} } }))
    );

    await expect(authenticatedAs(t, identity).action(api.revenuecat.syncFromStore, {})).resolves.toBeFalsy();
    await expect(t.run((ctx) => runEdge(isPro(ctx, identity.userId)))).resolves.toBeFalsy();
    vi.unstubAllGlobals();
});

test("expires an entitlement the store now reports as lapsed", async () => {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    const identity = await seedAuthUser(t);
    await grantPro(t, identity);
    vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
            Response.json({
                subscriber: {
                    entitlements: {
                        pro: {
                            expires_date: new Date(Date.now() - 86_400_000).toISOString(),
                            product_identifier: "com.tryoutlayr.app.pro.monthly",
                            purchase_date: new Date(Date.now() - 2 * 86_400_000).toISOString(),
                        },
                    },
                },
            })
        )
    );

    await expect(authenticatedAs(t, identity).action(api.revenuecat.syncFromStore, {})).resolves.toBeFalsy();
    await expect(t.run((ctx) => runEdge(isPro(ctx, identity.userId)))).resolves.toBeFalsy();
    vi.unstubAllGlobals();
});

test("stops asking the store when one account hammers the sync", async () => {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    const identity = await seedAuthUser(t);
    // Counts upstream calls, not answers: nothing is ever mirrored here, so without the limiter it would be 14.
    const fetchMock = vi.fn(async () => Response.json({ subscriber: { entitlements: {} } }));
    vi.stubGlobal("fetch", fetchMock);
    const caller = authenticatedAs(t, identity);

    for (let attempt = 0; attempt < 14; attempt += 1) {
        await caller.action(api.revenuecat.syncFromStore, {});
    }

    expect(fetchMock).toHaveBeenCalledTimes(12);
    vi.unstubAllGlobals();
});
