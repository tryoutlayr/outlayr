import { BankingProviderName } from "@outlayr/banking/provider";
import { bankingProviders } from "@outlayr/banking/registry";
import { OfferId } from "@outlayr/money/pro-catalog";
import { RevenueCat } from "convex-revenuecat";
import { getFunctionAddress, httpRouter } from "convex/server";
import type { PublicHttpAction } from "convex/server";
import { ConvexError } from "convex/values";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { receiveBankEmail } from "../confect/bankEmailReceive";
import { receiveBankEvent } from "../confect/banking";
import { captureEnrich } from "../confect/captureLookup";
import { CampaignTags, CheckoutTrigger, decodeCheckoutFailure } from "../confect/checkout";
import { errorRelay } from "../confect/errorRelay";
import { subscribe, unsubscribe } from "../confect/hookSubscriptions";
import { authUserById } from "../confect/lib/authUser";
import { BANK_EMAIL_PATH } from "../confect/lib/bankEmailWire";
import { authComponent, createAuth } from "../confect/lib/betterAuth";
import { MERCADO_PAGO_CALLBACK_PATH, revenueCatWebhookAuth, siteUrl } from "../confect/lib/config";
import { runEdge, runEdgeSync } from "../confect/lib/runEdge";
import { sha256Hex } from "../confect/lib/sha256Hex";
import { mcp } from "../confect/mcp";
import { PHOTO_LINK_PREFIX, receivePhoto } from "../confect/mcpPhotos";
import { receiveReturn } from "../confect/mercadopago";
import { getOriChat, postOriChat, stopOriChat } from "../confect/oriChat";
import { SUBSCRIPTION_WEBHOOK_TYPES, SubscriptionWebhook } from "../confect/proAnalytics";
import { revenuecat } from "../confect/revenuecat";
import { receiveInbound } from "../confect/webhooks";
import { components, internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

authComponent.registerRoutes(http, createAuth, { cors: true });

type HttpHandler = Parameters<typeof httpAction>[0];

// Convex keeps the original callback on registered actions but omits it from the public type.
function handlerOf(action: PublicHttpAction): HttpHandler {
    if (!("_handler" in action) || !Predicate.isFunction(action._handler)) {
        throw new Error("Missing Convex HTTP handler");
    }
    // SAFETY: httpActionGeneric assigns the callback unchanged.
    return action._handler as HttpHandler;
}

const ingest = handlerOf(
    new RevenueCat(components.revenuecat, {
        ...revenuecat.options,
        REVENUECAT_WEBHOOK_AUTH: Option.getOrUndefined(Option.map(runEdgeSync(revenueCatWebhookAuth), Redacted.value)),
    }).httpHandler()
);

const WebhookCustomer = Schema.Struct({
    type: Schema.optional(Schema.Unknown),
    cancel_reason: Schema.optional(Schema.Unknown),
    price: Schema.optional(Schema.Unknown),
    app_user_id: Schema.optional(Schema.Unknown),
    original_app_user_id: Schema.optional(Schema.Unknown),
    aliases: Schema.optional(Schema.Unknown),
    transferred_from: Schema.optional(Schema.Unknown),
    transferred_to: Schema.optional(Schema.Unknown),
    redeemed_by: Schema.optional(Schema.Unknown),
    redeemed_from: Schema.optional(Schema.Unknown),
});
const hasPayload = Schema.is(Schema.Struct({ payload: WebhookCustomer }));
const firstProcessed = Schema.is(Schema.Struct({ processed: Schema.Literal(true) }));
const decodeSubscriptionWebhook = Schema.decodeUnknownOption(SubscriptionWebhook);
const isRefundPrice = Schema.is(Schema.Number.check(Schema.isLessThan(0)));
const processWebhook = getFunctionAddress(components.revenuecat.webhooks.process).reference;

function revokesAccess(payload: typeof WebhookCustomer.Type) {
    return (
        payload.type === "EXPIRATION" ||
        payload.type === "REFUND" ||
        // Same test as the component's `processCancellation`: either signal marks a refund.
        (payload.type === "CANCELLATION" &&
            (payload.cancel_reason === "CUSTOMER_SUPPORT" || isRefundPrice(payload.price)))
    );
}

// The component normalizes in its own namespace and returns null for both malformed and erased ids.
const isCustomerId = Schema.is(Schema.String.check(Schema.isPattern(/^[a-z0-9]{32,37}$/)));

function customerIds(payload: typeof WebhookCustomer.Type) {
    const ids = [
        payload.app_user_id,
        payload.original_app_user_id,
        payload.aliases,
        payload.transferred_from,
        payload.transferred_to,
        payload.redeemed_by,
        payload.redeemed_from,
    ].flat();
    return [...new Set(ids.filter(isCustomerId))];
}

http.route({
    handler: httpAction((ctx, request) => runEdge(receiveReturn(ctx, request))),
    method: "GET",
    path: MERCADO_PAGO_CALLBACK_PATH,
});

http.route({
    path: "/webhooks/revenuecat",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
        const skipped = new Error("Erased customer");
        // The component only calls its mutation after authenticating, validating and redacting the event.
        const runMutation: typeof ctx.runMutation = async (ref, ...args) => {
            const input: unknown = args[0];
            const payload = hasPayload(input) ? input.payload : undefined;
            const ids = payload ? customerIds(payload) : [];
            const users = await Promise.all(ids.map((id) => authUserById(ctx, id)));
            if (ids.length > 0 && !users.some(Boolean)) {
                throw skipped;
            }
            const result = await ctx.runMutation(ref, ...args);
            // The component answers `processed: false` to a delivery it has already stored, so retries report nothing.
            const subscriptionEvent =
                getFunctionAddress(ref).reference === processWebhook &&
                firstProcessed(result) &&
                SUBSCRIPTION_WEBHOOK_TYPES.has(String(payload?.type))
                    ? decodeSubscriptionWebhook(payload)
                    : Option.none();
            if (Option.isSome(subscriptionEvent) && (await authUserById(ctx, subscriptionEvent.value.app_user_id))) {
                await ctx.scheduler.runAfter(0, internal.revenuecat.reportSubscriptionEvent, {
                    webhook: subscriptionEvent.value,
                });
            }
            await Promise.all(
                ids.map(async (appUserId) => {
                    if (!(await authUserById(ctx, appUserId))) {
                        await revenuecat.deleteCustomer(ctx, { appUserId });
                    } else if (
                        payload?.app_user_id === appUserId &&
                        getFunctionAddress(ref).reference === processWebhook &&
                        revokesAccess(payload)
                    ) {
                        // Sync rebuilds grantors from the latest product only, so the store decides after revocation.
                        await ctx.scheduler.runAfter(0, internal.revenuecat.reconcileFromStore, { appUserId });
                    }
                })
            );
            return result;
        };
        try {
            return await ingest({ ...ctx, runMutation }, request);
        } catch (error) {
            if (error === skipped) {
                return Response.json({ ignored: true });
            }
            throw error;
        }
    }),
});

const tokenResponse = Schema.is(Schema.Struct({ access_token: Schema.String }));

function guardToken(handler: HttpHandler) {
    return httpAction(async (ctx, request) => {
        const response = await handler(ctx, request);
        if (!response.ok) {
            return response;
        }
        const body: unknown = await response.clone().json();
        const grant = tokenResponse(body)
            ? await ctx.runQuery(components.mcp.tokens.verify, {
                  hash: await runEdge(sha256Hex(body.access_token)),
                  now: Date.now(),
              })
            : null;
        if (grant) {
            const { userId, grantId } = grant;
            if (await ctx.runQuery(internal.accountStatus.isLive, { userId })) {
                return response;
            }
            await ctx.runMutation(components.mcp.grants.revoke, { grantId, userId });
        }
        return Response.json({ error: "invalid_grant" }, { status: 400, headers: response.headers });
    });
}

const mcpRoutes = httpRouter();
mcp.registerRoutes(mcpRoutes);
for (const [path, method, handler] of mcpRoutes.getRoutes()) {
    http.route({
        path,
        method,
        handler: path === "/mcp/oauth/token" && method === "POST" ? guardToken(handlerOf(handler)) : handler,
    });
}

http.route({
    handler: httpAction((ctx, request) => runEdge(receivePhoto(ctx, request))),
    method: "PUT",
    pathPrefix: PHOTO_LINK_PREFIX,
});

// SAFETY: `Object.keys` widens to string[]; the registry is keyed by provider name.
for (const name of Object.keys(bankingProviders) as BankingProviderName[]) {
    http.route({
        handler: httpAction((ctx, request) => runEdge(receiveBankEvent(ctx, request, name))),
        method: "POST",
        path: `/banking/${name}`,
    });
}

const LOGO_PREFIX = "/banking/logos/";
const decodeProvider = Schema.decodeUnknownOption(BankingProviderName);

// A provider's list can carry ten thousand base64 logos, so the sync stores them once and points here instead.
http.route({
    handler: httpAction((ctx, request) =>
        runEdge(
            Effect.gen(function* serveLogo() {
                const rest = new URL(request.url).pathname.slice(LOGO_PREFIX.length);
                const separator = rest.indexOf("/");
                if (separator < 1) {
                    return new Response(null, { status: 404 });
                }
                const provider = decodeProvider(rest.slice(0, separator));
                let externalId = "";
                try {
                    externalId = decodeURIComponent(rest.slice(separator + 1));
                } catch {
                    // A malformed escape names no logo; answering 404 keeps it out of the error logs.
                }
                if (Option.isNone(provider) || externalId === "") {
                    return new Response(null, { status: 404 });
                }
                const logo = yield* Effect.promise(() =>
                    ctx.runQuery(internal.banking.institutionLogo, {
                        externalId,
                        provider: provider.value,
                    })
                );
                if (logo === null) {
                    return new Response(null, { status: 404 });
                }
                const bytes = Uint8Array.from(atob(logo.data), (char) => char.codePointAt(0) ?? 0);
                return new Response(bytes, {
                    headers: {
                        "Cache-Control": "public, max-age=31536000, immutable",
                        "Content-Type": logo.contentType,
                    },
                    status: 200,
                });
            })
        )
    ),
    method: "GET",
    pathPrefix: LOGO_PREFIX,
});

const decodeCheckoutBody = Schema.decodeUnknownOption(
    Schema.Struct({
        ...CampaignTags.fields,
        from: Schema.optional(Schema.Unknown),
        offer: OfferId,
        returnTo: Schema.optional(Schema.Literals(["plan", "pro"])),
    })
);
// A malformed trigger only loses the cancel link's label, never the checkout.
const isTrigger = Schema.is(CheckoutTrigger);

const billingCors = async () => ({
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Origin": await runEdge(siteUrl),
    Vary: "Origin",
});

http.route({
    handler: httpAction(async () => new Response(null, { headers: await billingCors(), status: 204 })),
    method: "OPTIONS",
    path: "/billing/checkout",
});
http.route({
    handler: httpAction(async (ctx, request) => {
        const headers = await billingCors();
        const body = decodeCheckoutBody(await request.json().catch(() => null));
        if (Option.isNone(body)) {
            return Response.json({ kind: "unavailable" }, { headers, status: 400 });
        }
        const country = request.headers.get("cf-ipcountry");
        const { from, offer, returnTo, ...campaign } = body.value;
        try {
            const result = await ctx.runAction(internal.billing.createCheckout, {
                ...campaign,
                country,
                from: isTrigger(from) ? from : undefined,
                offer,
                returnTo,
            });
            return Response.json(result, { headers });
        } catch (error) {
            const failure = error instanceof ConvexError ? Option.getOrNull(decodeCheckoutFailure(error.data)) : null;
            if (failure === null) {
                throw error;
            }
            return Response.json({ kind: "unavailable", ...failure }, { headers });
        }
    }),
    method: "POST",
    path: "/billing/checkout",
});

// The Wallet intent's only door, opened by a per-device key instead of a session: it runs on a locked phone.
http.route({
    handler: httpAction((ctx, request) => runEdge(captureEnrich(ctx, request))),
    method: "POST",
    path: "/capture/enrich",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(errorRelay(ctx, request, "decide"))),
    method: "POST",
    path: "/decide",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(errorRelay(ctx, request, "events"))),
    method: "POST",
    path: "/i/v0/e/",
});

// Only the Email Worker in apps/inbox calls this, with a signature over the address and the whole message.
http.route({
    handler: httpAction((ctx, request) => runEdge(receiveBankEmail(ctx, request))),
    method: "POST",
    path: BANK_EMAIL_PATH,
});

http.route({
    handler: httpAction((ctx, request) => runEdge(receiveInbound(ctx, request))),
    method: "POST",
    path: "/hooks/in",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(subscribe(ctx, request))),
    method: "POST",
    path: "/hooks/subscriptions",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(unsubscribe(ctx, request))),
    method: "DELETE",
    pathPrefix: "/hooks/subscriptions/",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(getOriChat(ctx, request))),
    method: "GET",
    path: "/ori/chat",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(postOriChat(ctx, request))),
    method: "POST",
    path: "/ori/chat",
});

http.route({
    handler: httpAction((ctx, request) => runEdge(stopOriChat(ctx, request))),
    method: "POST",
    path: "/ori/chat/stop",
});

http.route({
    handler: httpAction(() => Promise.resolve(Response.redirect("https://github.com/tryoutlayr/outlayr", 302))),
    method: "GET",
    path: "/source",
});

export default http;
