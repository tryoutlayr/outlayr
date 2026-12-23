import { describe, expect, it } from "vite-plus/test";

import {
    eventUuid,
    followsTrial,
    planEventBody,
    planProperties,
    SUBSCRIPTION_WEBHOOK_TYPES,
    subscriptionCapture,
    trialOf,
} from "./proAnalytics";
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
    currency: "USD",
    entitlement_ids: ["pro", "banking"],
    environment: "PRODUCTION",
    event_timestamp_ms: TRIAL_START,
    expiration_at_ms: TRIAL_START + 14 * DAY,
    id: "evt",
    original_transaction_id: "otx",
    period_type: "TRIAL",
    presented_offering_id: "annual_trial_14d",
    price: 0,
    price_in_purchased_currency: 0,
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
                country_code: "US",
                currency: "USD",
                entitlement_ids: ["pro", "banking"],
                is_trial_conversion: false,
                offering_id: "annual_trial_14d",
                period: "annual",
                period_type: "trial",
                price_local: 0,
                price_usd: 0,
                product_id: "com.tryoutlayr.app.pro.annual.trial14d",
                sandbox: false,
                store: "app_store",
                tier: "pro_banking",
                trial_days: 14,
            },
        });
    });

    it.each([
        ["INITIAL_PURCHASE", "subscription_purchased"],
        ["RENEWAL", "subscription_renewed"],
        ["CANCELLATION", "subscription_cancelled"],
        ["UNCANCELLATION", "subscription_uncancelled"],
        ["EXPIRATION", "subscription_expired"],
        ["BILLING_ISSUE", "subscription_billing_issue"],
        ["PRODUCT_CHANGE", "subscription_product_changed"],
    ])("reports a paid %s as %s, never as a trial event", (type, event) => {
        expect(SUBSCRIPTION_WEBHOOK_TYPES.has(type)).toBeTruthy();
        expect(subscriptionCapture(webhook({ period_type: "NORMAL", type }), null)).toMatchObject({
            event,
            properties: { period_type: "normal", trial_days: 0 },
        });
    });

    it("skips webhooks that are not a step in a subscription", () => {
        expect(subscriptionCapture(webhook({ type: "TRANSFER" }), null)).toBeNull();
        expect(SUBSCRIPTION_WEBHOOK_TYPES.has("TRANSFER")).toBeFalsy();
    });

    it("pairs the currency with the amount charged in it, not with RevenueCat's USD price", () => {
        const paid = webhook({
            currency: "CAD",
            period_type: "NORMAL",
            price: 27.725,
            price_in_purchased_currency: 38.99,
            type: "RENEWAL",
        });

        expect(subscriptionCapture(paid, null)?.properties).toMatchObject({
            currency: "CAD",
            price_local: 38.99,
            price_usd: 27.73,
        });
    });

    it("names why a subscription ended and what a change moves to", () => {
        const ended = webhook({ expiration_reason: "UNSUBSCRIBE", period_type: "NORMAL", type: "EXPIRATION" });
        const changed = webhook({
            new_product_id: "com.tryoutlayr.app.pro.annual",
            product_id: "outlayr_pro_v2:monthly",
            period_type: "NORMAL",
            type: "PRODUCT_CHANGE",
        });

        expect(subscriptionCapture(ended, null)?.properties.expiration_reason).toBe("UNSUBSCRIBE");
        expect(subscriptionCapture(changed, null)?.properties).toMatchObject({
            new_period: "annual",
            new_product_id: "com.tryoutlayr.app.pro.annual",
            new_tier: "pro_banking",
            period: "monthly",
            tier: "pro",
        });
    });

    it.each([
        { type: "BILLING_ISSUE" },
        { cancel_reason: "BILLING_ERROR", type: "CANCELLATION" },
        { expiration_reason: "BILLING_ERROR", type: "EXPIRATION" },
    ])("keeps a 7-day trial at 7 days when the grace period moves its expiry: $type", (overrides) => {
        const started = webhook({ expiration_at_ms: TRIAL_START + 7 * DAY });
        const failed = webhook({ ...overrides, expiration_at_ms: TRIAL_START + 13.8 * DAY });

        expect(followsTrial(failed)).toBeTruthy();
        expect(subscriptionCapture(failed, trialOf(failed, [started]))?.properties.trial_days).toBe(7);
        expect(subscriptionCapture(failed, null)?.properties.trial_days).toBeNull();
    });

    it("measures a trial cancellation from the trial's start, not the expiry", () => {
        const cancelled = subscriptionCapture(
            webhook({
                cancel_reason: "UNSUBSCRIBE",
                event_timestamp_ms: TRIAL_START + 30 * HOUR + 18 * 60_000,
                type: "CANCELLATION",
            }),
            null
        );

        expect(cancelled?.event).toBe("subscription_trial_cancelled");
        expect(cancelled?.properties.hours_since_trial_start).toBe(30.3);
        expect(cancelled?.properties.trial_days).toBe(14);
        expect(cancelled?.properties.cancel_reason).toBe("UNSUBSCRIBE");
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
            properties: { is_trial_conversion: true, price_usd: 34.99, trial_days: 14 },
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
