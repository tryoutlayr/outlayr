import { Period, planOfProduct, Tier } from "@outlayr/money/pro-catalog";
import type { Entitlement, Subscription } from "convex-revenuecat";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export const ProSource = Schema.Literals([
    "amazon",
    "app_store",
    "external",
    "galaxy",
    "mac_app_store",
    "paddle",
    "play_store",
    "pro_accounts",
    "promotional",
    "rc_billing",
    "roku",
    "stripe",
    "test_store",
    "unknown",
    "unknown_store",
]);
export type ProSource = typeof ProSource.Type;

export const PlanProperties = Schema.Struct({
    plan: Schema.Literals(["pro", "free"]),
    pro_expires_at: Schema.NullOr(Schema.String),
    pro_period: Schema.NullOr(Period),
    pro_product: Schema.NullOr(Schema.String),
    pro_sandbox: Schema.NullOr(Schema.Boolean),
    pro_source: Schema.NullOr(ProSource),
    pro_tier: Schema.NullOr(Tier),
    pro_trial: Schema.NullOr(Schema.Boolean),
});
export type PlanProperties = typeof PlanProperties.Type;

export interface PlanEventBody {
    readonly $set: Readonly<Record<string, boolean | string>>;
    readonly $unset: readonly string[];
}

type ActiveEntitlement = Pick<Entitlement, "expiresAtMs" | "isSandbox" | "productId" | "store">;
type ActiveSubscription = Pick<Subscription, "periodType">;

// RevenueCat stores are SCREAMING_CASE; PostHog breakdowns read better in lower case, and a new store falls back to
// "unknown" rather than inventing a value the dashboard does not filter on.
const SOURCE_BY_STORE = new Map<string, ProSource>(
    ProSource.literals.map((source): [string, ProSource] => [source.toUpperCase(), source])
);

const FREE: PlanProperties = {
    plan: "free",
    pro_expires_at: null,
    pro_period: null,
    pro_product: null,
    pro_sandbox: null,
    pro_source: null,
    pro_tier: null,
    pro_trial: null,
};

export function planProperties(
    entitlement: ActiveEntitlement | null,
    subscription: ActiveSubscription | null,
    grantedByProAccounts: boolean
): PlanProperties {
    if (entitlement === null) {
        return grantedByProAccounts
            ? { ...FREE, plan: "pro", pro_sandbox: false, pro_source: "pro_accounts", pro_trial: false }
            : FREE;
    }
    const productId = entitlement.productId ?? null;
    const known = planOfProduct(productId);
    return {
        plan: "pro",
        pro_expires_at: entitlement.expiresAtMs == null ? null : new Date(entitlement.expiresAtMs).toISOString(),
        pro_period: known?.period ?? null,
        pro_product: productId,
        pro_sandbox: entitlement.isSandbox,
        pro_source: entitlement.store == null ? "unknown" : (SOURCE_BY_STORE.get(entitlement.store) ?? "unknown"),
        pro_tier: known?.tier ?? null,
        pro_trial: subscription?.periodType === "TRIAL",
    };
}

// PostHog keeps person properties until they are unset, so a lapse must name every pro_* key or the old plan sticks.
export function planEventBody(properties: PlanProperties): PlanEventBody {
    const set: Record<string, boolean | string> = {};
    const unset: string[] = [];
    for (const [key, value] of Object.entries(properties)) {
        if (value === null) {
            unset.push(key);
        } else {
            set[key] = value;
        }
    }
    return { $set: set, $unset: unset };
}

export const SubscriptionEventName = Schema.Literals([
    "subscription_trial_started",
    "subscription_trial_cancelled",
    "subscription_trial_converted",
    "subscription_renewed",
    "subscription_expired",
]);
export type SubscriptionEventName = typeof SubscriptionEventName.Type;

// Webhook types that can map to a subscription event; the route schedules a report for these only.
export const SUBSCRIPTION_WEBHOOK_TYPES: ReadonlySet<string> = new Set([
    "INITIAL_PURCHASE",
    "CANCELLATION",
    "RENEWAL",
    "EXPIRATION",
]);

const OptionalNumber = Schema.optional(Schema.NullOr(Schema.Number));
const OptionalString = Schema.optional(Schema.NullOr(Schema.String));

// The RevenueCat webhook fields the subscription events read. Decoding drops the rest of the payload.
export const SubscriptionWebhook = Schema.Struct({
    app_user_id: Schema.String,
    cancel_reason: OptionalString,
    country_code: OptionalString,
    environment: OptionalString,
    event_timestamp_ms: Schema.Number,
    expiration_at_ms: OptionalNumber,
    id: Schema.String,
    is_trial_conversion: Schema.optional(Schema.NullOr(Schema.Boolean)),
    original_transaction_id: OptionalString,
    period_type: OptionalString,
    price: OptionalNumber,
    product_id: OptionalString,
    purchased_at_ms: OptionalNumber,
    store: OptionalString,
    type: Schema.String,
});
export type SubscriptionWebhook = typeof SubscriptionWebhook.Type;

export const SubscriptionProperties = Schema.Struct({
    cancel_reason: Schema.optional(Schema.NullOr(Schema.String)),
    country: Schema.NullOr(Schema.String),
    hours_since_trial_start: Schema.optional(Schema.NullOr(Schema.Number)),
    period: Schema.NullOr(Period),
    price_usd: Schema.NullOr(Schema.Number),
    sandbox: Schema.Boolean,
    store: ProSource,
    tier: Schema.NullOr(Tier),
    trial_days: Schema.NullOr(Schema.Number),
});
export type SubscriptionProperties = typeof SubscriptionProperties.Type;

export const SubscriptionCapture = Schema.Struct({
    event: SubscriptionEventName,
    properties: SubscriptionProperties,
});
export type SubscriptionCapture = typeof SubscriptionCapture.Type;

type TrialPeriod = Pick<SubscriptionWebhook, "expiration_at_ms" | "purchased_at_ms">;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

const isTrial = (webhook: Pick<SubscriptionWebhook, "period_type">) => webhook.period_type === "TRIAL";
const hundredths = (value: number) => Math.round(value * 100) / 100;

function subscriptionEventName(webhook: SubscriptionWebhook): SubscriptionEventName | null {
    switch (webhook.type) {
        case "INITIAL_PURCHASE": {
            return isTrial(webhook) ? "subscription_trial_started" : null;
        }
        case "CANCELLATION": {
            return isTrial(webhook) ? "subscription_trial_cancelled" : null;
        }
        case "RENEWAL": {
            return webhook.is_trial_conversion === true ? "subscription_trial_converted" : "subscription_renewed";
        }
        case "EXPIRATION": {
            return "subscription_expired";
        }
        default: {
            return null;
        }
    }
}

function trialDays({ expiration_at_ms: end, purchased_at_ms: start }: TrialPeriod) {
    return end == null || start == null ? null : Math.round((end - start) / DAY_MS);
}

// A conversion's RENEWAL covers the first paid period, so its trial length comes from the trial's own purchase.
function trialDaysOf(webhook: SubscriptionWebhook, trial: TrialPeriod | null) {
    if (isTrial(webhook)) {
        return trialDays(webhook);
    }
    if (webhook.is_trial_conversion === true) {
        return trial === null ? null : trialDays(trial);
    }
    return 0;
}

export function subscriptionCapture(
    webhook: SubscriptionWebhook,
    trial: TrialPeriod | null
): SubscriptionCapture | null {
    const event = subscriptionEventName(webhook);
    if (event === null) {
        return null;
    }
    const plan = planOfProduct(webhook.product_id ?? null);
    const properties: SubscriptionProperties = {
        country: webhook.country_code ?? null,
        period: plan?.period ?? null,
        price_usd: webhook.price == null ? null : hundredths(webhook.price),
        sandbox: webhook.environment === "SANDBOX",
        store: webhook.store == null ? "unknown" : (SOURCE_BY_STORE.get(webhook.store) ?? "unknown"),
        tier: plan?.tier ?? null,
        trial_days: trialDaysOf(webhook, trial),
    };
    if (event !== "subscription_trial_cancelled") {
        return { event, properties };
    }
    // During a trial, purchased_at_ms is the moment the trial began.
    const start = webhook.purchased_at_ms;
    const hours = start == null ? null : hundredths((webhook.event_timestamp_ms - start) / HOUR_MS);
    // RevenueCat also cancels a trial whose first charge failed (BILLING_ERROR) or was refunded, so the reason
    // separates a customer's own cancellation from those.
    return {
        event,
        properties: { ...properties, cancel_reason: webhook.cancel_reason ?? null, hours_since_trial_start: hours },
    };
}

const decodeWebhook = Schema.decodeUnknownOption(SubscriptionWebhook);

/** The trial a conversion ends: the trial INITIAL_PURCHASE of the same original transaction. */
export function trialOf(
    webhook: Pick<SubscriptionWebhook, "original_transaction_id">,
    payloads: readonly unknown[]
): TrialPeriod | null {
    const original = webhook.original_transaction_id;
    if (original == null) {
        return null;
    }
    for (const payload of payloads) {
        const prior = decodeWebhook(payload);
        if (
            Option.isSome(prior) &&
            prior.value.type === "INITIAL_PURCHASE" &&
            isTrial(prior.value) &&
            prior.value.original_transaction_id === original
        ) {
            return prior.value;
        }
    }
    return null;
}

// PostHog drops repeats of an event uuid, so one RevenueCat event id always yields the same RFC 4122 shape.
export function eventUuid(sha256: string) {
    const variant = "89ab".charAt(Number.parseInt(sha256.charAt(16), 16) % 4);
    return `${sha256.slice(0, 8)}-${sha256.slice(8, 12)}-8${sha256.slice(13, 16)}-${variant}${sha256.slice(17, 20)}-${sha256.slice(20, 32)}`;
}
