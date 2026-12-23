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
    "subscription_purchased",
    "subscription_renewed",
    "subscription_cancelled",
    "subscription_uncancelled",
    "subscription_expired",
    "subscription_billing_issue",
    "subscription_product_changed",
]);
export type SubscriptionEventName = typeof SubscriptionEventName.Type;

const EVENT_BY_TYPE = new Map<string, SubscriptionEventName>([
    ["INITIAL_PURCHASE", "subscription_purchased"],
    ["RENEWAL", "subscription_renewed"],
    ["CANCELLATION", "subscription_cancelled"],
    ["UNCANCELLATION", "subscription_uncancelled"],
    ["EXPIRATION", "subscription_expired"],
    ["BILLING_ISSUE", "subscription_billing_issue"],
    ["PRODUCT_CHANGE", "subscription_product_changed"],
]);

// Webhook types that map to a subscription event; the route schedules a report for these only.
export const SUBSCRIPTION_WEBHOOK_TYPES: ReadonlySet<string> = new Set(EVENT_BY_TYPE.keys());

const OptionalNumber = Schema.optional(Schema.NullOr(Schema.Number));
const OptionalString = Schema.optional(Schema.NullOr(Schema.String));

// The RevenueCat webhook fields the subscription events read. Decoding drops the rest of the payload.
export const SubscriptionWebhook = Schema.Struct({
    app_user_id: Schema.String,
    cancel_reason: OptionalString,
    country_code: OptionalString,
    currency: OptionalString,
    entitlement_ids: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
    environment: OptionalString,
    event_timestamp_ms: Schema.Number,
    expiration_at_ms: OptionalNumber,
    expiration_reason: OptionalString,
    id: Schema.String,
    is_trial_conversion: Schema.optional(Schema.NullOr(Schema.Boolean)),
    new_price_id: OptionalString,
    new_product_id: OptionalString,
    original_transaction_id: OptionalString,
    period_type: OptionalString,
    presented_offering_id: OptionalString,
    price: OptionalNumber,
    price_in_purchased_currency: OptionalNumber,
    product_id: OptionalString,
    purchased_at_ms: OptionalNumber,
    store: OptionalString,
    type: Schema.String,
});
export type SubscriptionWebhook = typeof SubscriptionWebhook.Type;

export const SubscriptionProperties = Schema.Struct({
    cancel_reason: OptionalString,
    country_code: Schema.NullOr(Schema.String),
    currency: Schema.NullOr(Schema.String),
    entitlement_ids: Schema.Array(Schema.String),
    expiration_reason: OptionalString,
    hours_since_trial_start: OptionalNumber,
    is_trial_conversion: Schema.Boolean,
    new_period: Schema.optional(Schema.NullOr(Period)),
    new_product_id: OptionalString,
    new_tier: Schema.optional(Schema.NullOr(Tier)),
    offering_id: Schema.NullOr(Schema.String),
    period: Schema.NullOr(Period),
    period_type: Schema.NullOr(Schema.String),
    price_local: Schema.NullOr(Schema.Number),
    price_usd: Schema.NullOr(Schema.Number),
    product_id: Schema.NullOr(Schema.String),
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
    if (webhook.type === "INITIAL_PURCHASE" && isTrial(webhook)) {
        return "subscription_trial_started";
    }
    if (webhook.type === "CANCELLATION" && isTrial(webhook)) {
        return "subscription_trial_cancelled";
    }
    if (webhook.type === "RENEWAL" && webhook.is_trial_conversion === true) {
        return "subscription_trial_converted";
    }
    return EVENT_BY_TYPE.get(webhook.type) ?? null;
}

/** Whether the event's trial length has to come from the trial's own purchase. */
export const followsTrial = (webhook: SubscriptionWebhook) =>
    webhook.is_trial_conversion === true || (isTrial(webhook) && webhook.type !== "INITIAL_PURCHASE");

function trialDays({ expiration_at_ms: end, purchased_at_ms: start }: TrialPeriod) {
    return end == null || start == null ? null : Math.round((end - start) / DAY_MS);
}

const chargeFailed = (webhook: SubscriptionWebhook) =>
    webhook.type === "BILLING_ISSUE" ||
    webhook.cancel_reason === "BILLING_ERROR" ||
    webhook.expiration_reason === "BILLING_ERROR";

function trialDaysOf(webhook: SubscriptionWebhook, trial: TrialPeriod | null) {
    if (!isTrial(webhook) && webhook.is_trial_conversion !== true) {
        return 0;
    }
    if (trial !== null) {
        return trialDays(trial);
    }
    // A conversion's dates cover the first paid period, and a failed charge pushes the trial's expiry out by the
    // store's grace period, so a 7-day trial would read as 14.
    return webhook.is_trial_conversion === true || chargeFailed(webhook) ? null : trialDays(webhook);
}

// Each reason exists on one webhook type only, so the other events leave the key out.
function detailsOf(webhook: SubscriptionWebhook): Partial<SubscriptionProperties> {
    switch (webhook.type) {
        case "CANCELLATION": {
            // RevenueCat also cancels when a charge fails (BILLING_ERROR) or is refunded (CUSTOMER_SUPPORT), so the
            // reason separates a customer's own cancellation from those.
            const reason = { cancel_reason: webhook.cancel_reason ?? null };
            if (!isTrial(webhook)) {
                return reason;
            }
            // During a trial, purchased_at_ms is the moment the trial began.
            const start = webhook.purchased_at_ms;
            const hours = start == null ? null : hundredths((webhook.event_timestamp_ms - start) / HOUR_MS);
            return { ...reason, hours_since_trial_start: hours };
        }
        case "EXPIRATION": {
            return { expiration_reason: webhook.expiration_reason ?? null };
        }
        case "PRODUCT_CHANGE": {
            // The event's own product, tier and period are the plan being left.
            const next = planOfProduct(webhook.new_product_id ?? null);
            return {
                new_period: next?.period ?? null,
                new_product_id: webhook.new_product_id ?? null,
                new_tier: next?.tier ?? null,
            };
        }
        default: {
            return {};
        }
    }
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
    return {
        event,
        properties: {
            country_code: webhook.country_code ?? null,
            currency: webhook.currency ?? null,
            entitlement_ids: webhook.entitlement_ids ?? [],
            is_trial_conversion: webhook.is_trial_conversion === true,
            offering_id: webhook.presented_offering_id ?? null,
            period: plan?.period ?? null,
            period_type: webhook.period_type?.toLowerCase() ?? null,
            // RevenueCat's own `price` is always USD; `currency` belongs to the purchased amount.
            price_local: webhook.price_in_purchased_currency ?? null,
            price_usd: webhook.price == null ? null : hundredths(webhook.price),
            product_id: webhook.product_id ?? null,
            sandbox: webhook.environment === "SANDBOX",
            store: webhook.store == null ? "unknown" : (SOURCE_BY_STORE.get(webhook.store) ?? "unknown"),
            tier: plan?.tier ?? null,
            trial_days: trialDaysOf(webhook, trial),
            ...detailsOf(webhook),
        },
    };
}

const decodeWebhook = Schema.decodeUnknownOption(SubscriptionWebhook);

/** The trial a later event belongs to: the trial INITIAL_PURCHASE of the same original transaction. */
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
