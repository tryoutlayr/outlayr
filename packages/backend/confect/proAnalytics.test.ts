import { describe, expect, it } from "vite-plus/test";

import { eventUuid, planEventBody, planProperties, subscriptionCapture, trialOf } from "./proAnalytics";
import type { SubscriptionWebhook } from "./proAnalytics";

describe("plan properties", () => {
    it("unsets every pro_* key when the user is free, so a lapsed plan cannot stick", () => {
        const body = planEventBody(planProperties(null, null, false));

        expect(body.$set).toStrictEqual({ plan: "free" });
        expect(body.$unset).toStrictEqual([
            "pro_expires_at",
            "pro_period",
            "pro_product",
            "pro_sandbox",
            "pro_source",
            "pro_tier",
            "pro_trial",
        ]);
    });

    it("names PRO_ACCOUNTS as the source, so an email grant is not read as a store purchase", () => {
        expect(planProperties(null, null, true)).toMatchObject({
            plan: "pro",
            pro_sandbox: false,
            pro_source: "pro_accounts",
            pro_trial: false,
        });
    });
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TRIAL_START = Date.UTC(2026, 11, 1);

const webhook = (overrides: Partial<SubscriptionWebhook>): SubscriptionWebhook => ({
    app_user_id: "user",
    country_code: "US",
    environment: "PRODUCTION",
    event_timestamp_ms: TRIAL_START,
    expiration_at_ms: TRIAL_START + 14 * DAY,
    id: "evt",
    original_transaction_id: "otx",
    period_type: "TRIAL",
    price: 0,
    product_id: "com.tryoutlayr.app.pro.annual.trial14d",
    purchased_at_ms: TRIAL_START,
    store: "APP_STORE",
    type: "INITIAL_PURCHASE",
    ...overrides,
});

describe("subscription events", () => {
    it("reads a trial purchase as trial_started with the plan, store and trial length", () => {
        expect(subscriptionCapture(webhook({}), null)).toStrictEqual({
            event: "subscription_trial_started",
            properties: {
                country: "US",
                period: "annual",
                price_usd: 0,
                sandbox: false,
                store: "app_store",
                tier: "pro_banking",
                trial_days: 14,
            },
        });
    });

    it("emits nothing for a paid first purchase or a paid cancellation, which are not trial events", () => {
        expect(subscriptionCapture(webhook({ period_type: "NORMAL" }), null)).toBeNull();
        expect(subscriptionCapture(webhook({ period_type: "NORMAL", type: "CANCELLATION" }), null)).toBeNull();
    });

    it("measures a trial cancellation from the trial's start, not the expiry", () => {
        const cancelled = subscriptionCapture(
            webhook({
                cancel_reason: "BILLING_ERROR",
                event_timestamp_ms: TRIAL_START + 30 * HOUR + 18 * 60_000,
                type: "CANCELLATION",
            }),
            null
        );

        expect(cancelled?.event).toBe("subscription_trial_cancelled");
        expect(cancelled?.properties.hours_since_trial_start).toBe(30.3);
        expect(cancelled?.properties.trial_days).toBe(14);
        expect(cancelled?.properties.cancel_reason).toBe("BILLING_ERROR");
    });

    it("splits a renewal into a conversion and a plain renewal, with the trial length on the conversion", () => {
        const paid = {
            event_timestamp_ms: TRIAL_START + 14 * DAY,
            expiration_at_ms: TRIAL_START + 379 * DAY,
            period_type: "NORMAL",
            price: 34.99,
            purchased_at_ms: TRIAL_START + 14 * DAY,
            type: "RENEWAL",
        };
        const trial = trialOf(webhook({}), [webhook({ original_transaction_id: "other" }), webhook({})]);

        const converted = subscriptionCapture(webhook({ ...paid, is_trial_conversion: true }), trial);
        const renewed = subscriptionCapture(webhook({ ...paid, is_trial_conversion: false }), null);

        expect(converted).toMatchObject({
            event: "subscription_trial_converted",
            properties: { price_usd: 34.99, trial_days: 14 },
        });
        expect(renewed).toMatchObject({ event: "subscription_renewed", properties: { trial_days: 0 } });
    });

    it("names Play and Stripe purchases by store and Play base plans by period", () => {
        expect(
            subscriptionCapture(
                webhook({
                    period_type: "NORMAL",
                    product_id: "outlayr_pro_v2:monthly",
                    store: "PLAY_STORE",
                    type: "EXPIRATION",
                }),
                null
            )
        ).toMatchObject({
            event: "subscription_expired",
            properties: { period: "monthly", store: "play_store", tier: "pro" },
        });
        expect(
            subscriptionCapture(
                webhook({
                    period_type: "NORMAL",
                    product_id: "outlayr_v2_pro_banking_annual",
                    store: "STRIPE",
                    type: "RENEWAL",
                }),
                null
            )?.properties
        ).toMatchObject({ period: "annual", store: "stripe", tier: "pro_banking" });
    });

    it("derives a stable, valid UUID from the event digest so PostHog can drop repeats", () => {
        const digest = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

        expect(eventUuid(digest)).toBe(eventUuid(digest));
        expect(eventUuid(digest)).not.toBe(eventUuid(digest.replace("0123", "4567")));
        expect(eventUuid(digest)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    });
});
