import {
    CATALOG_COUNTRIES,
    OFFERS,
    offerPrice,
    planOfPriceKey,
    portalSlot,
    webPriceKey,
} from "@outlayr/money/pro-catalog";
import type { OfferId, OfferPrice } from "@outlayr/money/pro-catalog";
import { stripeMajorUnits } from "@outlayr/money/stripe-units";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import type { CheckoutOptions } from "./checkout";
import { revenueCatStripePublicKey, stripeSecretKey, stripeUpgradePortalConfig } from "./lib/config";
import { afterUpstreamWrite } from "./lib/lateWrites";

const STRIPE_API = "https://api.stripe.com/v1";
const STRIPE_VERSION = "2026-04-22.dahlia";
const RECEIPTS_URL = "https://api.revenuecat.com/v1/receipts";
const TIMEOUT = Duration.seconds(15);
const PAYMENTS_SHOWN = 12;

export class StripeError extends Schema.TaggedError<StripeError>()("StripeError", {
    cause: Schema.optional(Schema.Defect()),
    path: Schema.String,
    reason: Schema.Literals(["unconfigured", "status", "transport"]),
    status: Schema.optional(Schema.Number),
}) {
    override get message(): string {
        return `Stripe ${this.path} failed: ${this.reason}${this.status === undefined ? "" : ` ${this.status}`}`;
    }
}

const transport = (path: string) => (cause: unknown) => new StripeError({ cause, path, reason: "transport" });

const stripeCall = <A, I>(schema: Schema.Codec<A, I>, path: string, form?: Readonly<Record<string, string>>) => {
    const call = Effect.fn("Stripe.call")(
        function* call() {
            const key = yield* stripeSecretKey;
            if (Option.isNone(key)) {
                return yield* new StripeError({ path, reason: "unconfigured" });
            }
            const url = `${STRIPE_API}${path}`;
            const response = yield* HttpClient.execute(
                (form
                    ? HttpClientRequest.post(url).pipe(HttpClientRequest.bodyUrlParams(form))
                    : HttpClientRequest.get(url)
                ).pipe(
                    HttpClientRequest.bearerToken(Redacted.value(key.value)),
                    HttpClientRequest.setHeader("Stripe-Version", STRIPE_VERSION)
                )
            );
            if (response.status < 200 || response.status >= 300) {
                return yield* new StripeError({ path, reason: "status", status: response.status });
            }
            return yield* HttpIncomingMessage.schemaBodyJson(schema)(response);
        },
        Effect.timeout(TIMEOUT),
        Effect.catchTags({
            HttpClientError: transport(path),
            SchemaError: transport(path),
            TimeoutError: transport(path),
        })
    );
    return call();
};

const List = <A, I>(item: Schema.Codec<A, I>) => Schema.Struct({ data: Schema.Array(item) });
const WithId = Schema.Struct({ id: Schema.String });

const quoted = (value: string) => value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");

const CustomerPage = Schema.Struct({
    data: Schema.Array(WithId),
    next_page: Schema.optional(Schema.NullOr(Schema.String)),
});

function searchCustomers(appUserId: string, page?: string | null) {
    const query = encodeURIComponent(`metadata['app_user_id']:'${quoted(appUserId)}'`);
    const cursor = page ? `&page=${encodeURIComponent(page)}` : "";
    return stripeCall(CustomerPage, `/customers/search?query=${query}${cursor}`);
}

export const findCustomer = Effect.fn("Stripe.findCustomer")(function* findCustomer(appUserId: string) {
    const { data } = yield* searchCustomers(appUserId);
    return data[0]?.id ?? null;
});

export interface BillingUser {
    readonly email: string;
    readonly id: string;
    readonly name: string;
}

export const ensureCustomer = Effect.fn("Stripe.ensureCustomer")(function* ensureCustomer(user: BillingUser) {
    const found = yield* findCustomer(user.id);
    if (found !== null) {
        return found;
    }
    const { id } = yield* stripeCall(WithId, "/customers", {
        email: user.email,
        "metadata[app_user_id]": user.id,
        name: user.name,
    }).pipe(afterUpstreamWrite(user.id));
    return id;
});

export const priceIdForKey = Effect.fn("Stripe.priceIdForKey")(function* priceIdForKey(key: string) {
    const { data } = yield* stripeCall(
        List(WithId),
        `/prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(key)}`
    );
    return data[0]?.id ?? null;
});

export interface CheckoutInput extends CheckoutOptions {
    readonly appUserId: string;
    readonly customerId: string;
    readonly offer: OfferId;
    readonly priceId: string;
    readonly siteUrl: string;
}

function checkoutUrls({ from, offer, returnTo, siteUrl }: CheckoutInput) {
    if (returnTo === "plan") {
        const plan = new URL("/settings/plan", siteUrl).href;
        return { cancel_url: plan, success_url: `${plan}?checkout={CHECKOUT_SESSION_ID}` };
    }
    if (returnTo !== "pro") {
        return { cancel_url: siteUrl, success_url: `${siteUrl}/?checkout={CHECKOUT_SESSION_ID}` };
    }
    const cancel = new URL("/pro", siteUrl);
    const success = `${cancel.href}?checkout={CHECKOUT_SESSION_ID}`;
    const { period, tier } = OFFERS[offer];
    cancel.searchParams.set("plan", period);
    cancel.searchParams.set("tier", tier === "pro_banking" ? "banking" : "pro");
    if (from) {
        cancel.searchParams.set("from", from);
    }
    return { cancel_url: cancel.href, success_url: success };
}

export function checkoutForm(input: CheckoutInput) {
    const tags = {
        trigger: input.from,
        utm_campaign: input.utm_campaign,
        utm_content: input.utm_content,
        utm_medium: input.utm_medium,
        utm_source: input.utm_source,
        utm_term: input.utm_term,
    };
    // On the subscription too, so renewals and refunds in Stripe still name the campaign that sold them.
    const metadata = Object.entries(tags).flatMap(([key, value]) =>
        value ? [[`metadata[${key}]`, value] as const, [`subscription_data[metadata][${key}]`, value] as const] : []
    );
    return {
        ...Object.fromEntries(metadata),
        ...checkoutUrls(input),
        customer: input.customerId,
        "line_items[0][price]": input.priceId,
        "line_items[0][quantity]": "1",
        "managed_payments[enabled]": "true",
        "metadata[app_user_id]": input.appUserId,
        mode: "subscription",
        "subscription_data[metadata][app_user_id]": input.appUserId,
    };
}

export const createCheckoutSession = Effect.fn("Stripe.createCheckoutSession")(function* createCheckoutSession(
    input: CheckoutInput
) {
    const { url } = yield* stripeCall(
        Schema.Struct({ url: Schema.String }),
        "/checkout/sessions",
        checkoutForm(input)
    ).pipe(afterUpstreamWrite(input.appUserId));
    return url;
});

const CheckoutSession = Schema.Struct({
    id: Schema.String,
    metadata: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
    status: Schema.NullOr(Schema.String),
});

export const paidSession = Effect.fn("Stripe.paidSession")(function* paidSession(id: string, appUserId: string) {
    const session = yield* stripeCall(CheckoutSession, `/checkout/sessions/${encodeURIComponent(id)}`);
    return session.status === "complete" && session.metadata?.app_user_id === appUserId;
});

export const paidSessionIds = Effect.fn("Stripe.paidSessionIds")(function* paidSessionIds(customerId: string) {
    const { data } = yield* stripeCall(
        List(CheckoutSession),
        `/checkout/sessions?status=complete&limit=20&customer=${encodeURIComponent(customerId)}`
    );
    return data.map((session) => session.id);
});

export const postReceipt = Effect.fn("Stripe.postReceipt")(function* postReceipt(appUserId: string, sessionId: string) {
    const path = "revenuecat receipts";
    const key = yield* revenueCatStripePublicKey;
    if (Option.isNone(key)) {
        return yield* new StripeError({ path, reason: "unconfigured" });
    }
    const response = yield* HttpClient.execute(
        HttpClientRequest.post(RECEIPTS_URL).pipe(
            HttpClientRequest.bearerToken(Redacted.value(key.value)),
            HttpClientRequest.setHeader("X-Platform", "stripe"),
            HttpClientRequest.bodyJsonUnsafe({ app_user_id: appUserId, fetch_token: sessionId })
        )
    ).pipe(
        Effect.timeout(TIMEOUT),
        Effect.catchTags({ HttpClientError: transport(path), TimeoutError: transport(path) }),
        afterUpstreamWrite(appUserId)
    );
    if (response.status < 200 || response.status >= 300) {
        return yield* new StripeError({ path, reason: "status", status: response.status });
    }
});

const Subscription = Schema.Struct({
    id: Schema.String,
    items: List(
        Schema.Struct({
            id: Schema.String,
            price: Schema.Struct({ currency: Schema.String, lookup_key: Schema.NullOr(Schema.String) }),
        })
    ),
});

const UPGRADE = {
    annual: { from: "pro_annual", to: "pro_banking_annual" },
    monthly: { from: "pro_monthly", to: "pro_banking_monthly" },
} as const;

/**
 * Only Pro without banks moves up, priced for the market whose Pro price the buyer pays, so browsing from
 * another country never changes it. Markets sharing that Pro price prefer the visitor's, then the US. A
 * retired Pro price names no market, so the visitor's, the US or any other market charging its currency wins.
 */
export function upgradeOffer(country: string | null, lookupKey: string | null, currency: string): OfferPrice | null {
    const plan = planOfPriceKey(lookupKey);
    if (plan?.tier !== "pro" || plan.period === "lifetime") {
        return null;
    }
    const { from, to } = UPGRADE[plan.period];
    // A null market is the US, so collect matches instead of letting find's undefined and null blur.
    const markets = [
        ...[country, null, ...CATALOG_COUNTRIES].filter(
            (candidate) => webPriceKey(offerPrice(candidate, from, "web")) === lookupKey
        ),
        ...[country, null, ...CATALOG_COUNTRIES].filter(
            (candidate) => offerPrice(candidate, to, "web").currency.toLowerCase() === currency.toLowerCase()
        ),
    ];
    return markets.map((market) => offerPrice(market, to, "web"))[0] ?? null;
}

const upgradeTarget = Effect.fn("Stripe.upgradeTarget")(function* upgradeTarget(
    customerId: string,
    country: string | null
) {
    const { data } = yield* stripeCall(
        List(Subscription),
        `/subscriptions?status=active&limit=10&customer=${encodeURIComponent(customerId)}`
    );
    for (const subscription of data) {
        // Stripe's confirm flow updates exactly one item.
        const [item, ...rest] = subscription.items.data;
        const offer =
            item === undefined || rest.length > 0
                ? null
                : upgradeOffer(country, item.price.lookup_key, item.price.currency);
        const priceId = offer === null ? null : yield* priceIdForKey(webPriceKey(offer));
        if (item !== undefined && offer !== null && priceId !== null) {
            return { itemId: item.id, priceId, subscriptionId: subscription.id, slot: portalSlot(offer) };
        }
    }
    return null;
});

/**
 * With `upgrade`, the portal opens on a confirm step that moves a Pro subscription to Pro + Banking in its own
 * currency and period. Without an eligible subscription or the upgrade configuration, the plain portal opens.
 */
export const portalUrl = Effect.fn("Stripe.portalUrl")(function* portalUrl(
    customerId: string,
    siteUrl: string,
    upgrade: { readonly country: string | null } | null = null
) {
    const returnUrl = `${siteUrl}/settings/plan`;
    const session = (flow: Readonly<Record<string, string>>) =>
        stripeCall(Schema.Struct({ url: Schema.String }), "/billing_portal/sessions", {
            customer: customerId,
            return_url: returnUrl,
            ...flow,
        });
    const configurations = upgrade === null ? Option.none() : yield* stripeUpgradePortalConfig;
    const target =
        upgrade === null || Option.isNone(configurations) ? null : yield* upgradeTarget(customerId, upgrade.country);
    const configuration =
        target === null || Option.isNone(configurations) ? undefined : configurations.value.split(",")[target.slot];
    if (target === null || configuration === undefined) {
        return (yield* session({})).url;
    }
    // Each upgrade configuration lists only Pro + Banking prices of its slot; Stripe refuses anything else.
    const { url } = yield* session({
        configuration,
        "flow_data[after_completion][redirect][return_url]": returnUrl,
        "flow_data[after_completion][type]": "redirect",
        "flow_data[subscription_update_confirm][items][0][id]": target.itemId,
        "flow_data[subscription_update_confirm][items][0][price]": target.priceId,
        "flow_data[subscription_update_confirm][items][0][quantity]": "1",
        "flow_data[subscription_update_confirm][subscription]": target.subscriptionId,
        "flow_data[type]": "subscription_update_confirm",
    }).pipe(Effect.catchTags({ StripeError: () => session({}) }));
    return url;
});

export const catalogPrice = Effect.fn("Stripe.catalogPrice")(function* catalogPrice(priceId: string) {
    const price = yield* stripeCall(
        Schema.Struct({
            currency: Schema.String,
            lookup_key: Schema.NullOr(Schema.String),
            unit_amount: Schema.NullOr(Schema.Number),
        }),
        `/prices/${encodeURIComponent(priceId)}`
    );
    const currency = price.currency.toUpperCase();
    return {
        plan: planOfPriceKey(price.lookup_key),
        price: price.unit_amount === null ? null : { amount: stripeMajorUnits(price.unit_amount, currency), currency },
    };
});

const Charge = Schema.Struct({
    amount: Schema.Number,
    created: Schema.Number,
    currency: Schema.String,
    status: Schema.String,
});
const Invoice = Schema.Struct({ created: Schema.Number, currency: Schema.String, total: Schema.Number });

const paymentOf = (amount: number, created: number, rawCurrency: string) => {
    const currency = rawCurrency.toUpperCase();
    return { amount: stripeMajorUnits(amount, currency), atMs: created * 1000, currency };
};

export const recentPayments = Effect.fn("Stripe.recentPayments")(function* recentPayments(customerId: string) {
    const customer = encodeURIComponent(customerId);
    const { data: invoices } = yield* stripeCall(
        List(Invoice),
        `/invoices?status=paid&limit=${PAYMENTS_SHOWN}&customer=${customer}`
    );
    if (invoices.length > 0) {
        return invoices.map((invoice) => paymentOf(invoice.total, invoice.created, invoice.currency));
    }
    const { data: charges } = yield* stripeCall(List(Charge), `/charges?limit=${PAYMENTS_SHOWN}&customer=${customer}`);
    return charges
        .filter((charge) => charge.status === "succeeded")
        .map((charge) => paymentOf(charge.amount, charge.created, charge.currency));
});

export const eraseStripeCustomer = Effect.fn("Stripe.eraseStripeCustomer")(function* eraseStripeCustomer(
    appUserId: string
) {
    const key = yield* stripeSecretKey;
    if (Option.isNone(key)) {
        return;
    }
    // Finish paging before deleting so removing a result cannot shift later pages.
    const ids = new Set<string>();
    let cursor: string | null | undefined;
    do {
        const page = yield* searchCustomers(appUserId, cursor);
        for (const customer of page.data) {
            ids.add(customer.id);
        }
        cursor = page.next_page;
    } while (cursor);
    for (const customerId of ids) {
        const path = `/customers/${customerId}`;
        const response = yield* HttpClient.execute(
            HttpClientRequest.delete(`${STRIPE_API}${path}`).pipe(
                HttpClientRequest.bearerToken(Redacted.value(key.value))
            )
        ).pipe(
            Effect.timeout(TIMEOUT),
            Effect.catchTags({ HttpClientError: transport(path), TimeoutError: transport(path) })
        );
        if ((response.status < 200 || response.status >= 300) && response.status !== 404) {
            return yield* new StripeError({ path, reason: "status", status: response.status });
        }
    }
});
