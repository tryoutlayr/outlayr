import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { PRO_ENTITLEMENT_ID } from "@outlayr/money/contract";
import type { Entitlement } from "@outlayr/money/pro-catalog";
import { productGrantsBanking } from "@outlayr/money/pro-catalog";
import { RevenueCat } from "convex-revenuecat";
import type { FunctionReturnType } from "convex/server";
import type * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import type { HttpClientError } from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components, internal } from "../convex/_generated/api";
import type { Campaign } from "./checkout";
import { bankingEntitlement, proAccounts, revenueCatSecretKey } from "./lib/config";
import { providerFailure, recoveryError } from "./lib/convexError";
import { afterUpstreamWrite, unsettled } from "./lib/lateWrites";

const REVENUECAT_TIMEOUT = Duration.seconds(10);
const SUBSCRIBERS_URL = "https://api.revenuecat.com/v1/subscribers";

export const revenuecat: RevenueCat = new RevenueCat(components.revenuecat, {
    hooks: {
        onEntitlementActivated: internal.revenuecat.entitlementActivated,
        onEntitlementDeactivated: internal.revenuecat.entitlementDeactivated,
    },
});

export class ProRequired extends Schema.TaggedError<ProRequired>()("ProRequired", {
    message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed("Outlayr Pro is required for this"))),
}) {}

export class RevenueCatError extends Schema.TaggedError<RevenueCatError>()("RevenueCatError", {
    cause: Schema.optional(Schema.Defect()),
    operation: Schema.Literals(["eraseCustomer", "grantPromotional", "readSubscriber"]),
    reason: Schema.Literals(["unconfigured", "status", "transport"]),
    status: Schema.optional(Schema.Number),
}) {
    override get message(): string {
        if (this.reason === "unconfigured") {
            const consequence =
                this.operation === "grantPromotional"
                    ? "a promotional month cannot be granted"
                    : "the upstream customer cannot be erased";
            return `REVENUECAT_SECRET_KEY is not set; ${consequence}`;
        }
        if (this.reason === "status") {
            const action = this.operation === "grantPromotional" ? "promotional grant" : "customer erase";
            return `RevenueCat ${action} failed with ${this.status}`;
        }
        return `RevenueCat request failed during ${this.operation}`;
    }
}

const EVERYONE = "all";

const decodeVerifiedUser = Schema.decodeUnknownOption(
    Schema.Struct({ email: Schema.String, emailVerified: Schema.Literal(true) })
);

export const grantedPro = Effect.fn("RevenueCat.grantedPro")(function* grantedPro(
    ctx: Parameters<typeof revenuecat.hasEntitlement>[0],
    userId: string
) {
    const accounts = yield* Effect.orDie(proAccounts);
    if (accounts.length === 0) {
        return false;
    }
    if (accounts.length === 1 && accounts[0] === EVERYONE) {
        return true;
    }
    const user = yield* Effect.promise(() =>
        ctx.runQuery(components.betterAuth.adapter.findOne, {
            model: "user",
            where: [{ field: "_id", value: userId }],
        })
    );
    return decodeVerifiedUser(user).pipe(Option.exists(({ email }) => accounts.includes(email.toLowerCase())));
});

export const isPro = Effect.fn("RevenueCat.isPro")(function* isPro(
    ctx: Parameters<typeof revenuecat.hasEntitlement>[0],
    userId: string
) {
    const entitled = yield* Effect.promise(() =>
        revenuecat.hasEntitlement(ctx, { appUserId: userId, entitlementId: PRO_ENTITLEMENT_ID })
    );
    return entitled || (yield* grantedPro(ctx, userId));
});

type Entitled = Pick<
    FunctionReturnType<typeof components.revenuecat.entitlements.list>[number],
    "entitlementId" | "productId"
>;

// Store and Play products sold before the split still grant bank sync when RevenueCat's mirror predates `banking`.
const includesBanking = ({ entitlementId, productId }: Entitled) =>
    entitlementId === "banking" || (entitlementId === PRO_ENTITLEMENT_ID && productGrantsBanking(productId ?? null));

export const hasBanking = Effect.fn("RevenueCat.hasBanking")(function* hasBanking(
    ctx: Parameters<typeof isPro>[0],
    userId: string
) {
    if (!(yield* Effect.orDie(bankingEntitlement))) {
        return yield* isPro(ctx, userId);
    }
    const active = yield* Effect.promise(() => revenuecat.getActiveEntitlements(ctx, { appUserId: userId }));
    return active.some(includesBanking);
});

// When the last plan with bank sync ended, or null when the mirror holds no date. A plan revoked outright has none.
export const bankingEndedAt = Effect.fn("RevenueCat.bankingEndedAt")(function* bankingEndedAt(
    ctx: Parameters<typeof isPro>[0],
    userId: string
) {
    const isSplit = yield* Effect.orDie(bankingEntitlement);
    const now = yield* Clock.currentTimeMillis;
    const appUserId = userId;
    const [entitlements, subscriptions] = yield* Effect.promise(() =>
        Promise.all([
            ctx.runQuery(components.revenuecat.entitlements.list, { appUserId }),
            ctx.runQuery(components.revenuecat.subscriptions.getByUser, { appUserId }),
        ])
    );
    const ends = [
        ...entitlements
            .filter((row) => (isSplit ? includesBanking(row) : row.entitlementId === PRO_ENTITLEMENT_ID))
            // A plan lost early, to a refund or a transfer, keeps the expiry it was sold with.
            .map(({ expiresAtMs = Number.POSITIVE_INFINITY, isActive, updatedAt }) =>
                isActive && expiresAtMs <= now ? expiresAtMs : Math.min(expiresAtMs, updatedAt)
            ),
        // A lower plan takes over the `pro` entitlement, and only the old product still says when it ended.
        ...subscriptions
            .filter(({ kind, productId }) => kind !== "consumable" && (!isSplit || productGrantsBanking(productId)))
            .flatMap(
                ({ expirationAtMs, gracePeriodExpirationAtMs, refundedAtMs }) =>
                    refundedAtMs ??
                    (expirationAtMs === undefined ? [] : Math.max(expirationAtMs, gracePeriodExpirationAtMs ?? 0))
            )
            .filter((endedAt) => endedAt <= now),
    ];
    return ends.length === 0 ? null : Math.max(...ends);
});

// Changes with every write to the person's mirrored plan, so an answer RevenueCat gave before one can be refused.
export const planMark = (ctx: Parameters<typeof isPro>[0], userId: string) =>
    Effect.promise(() => ctx.runQuery(components.revenuecat.entitlements.list, { appUserId: userId })).pipe(
        Effect.map((rows) => JSON.stringify(rows))
    );

export const requirePro = Effect.fn("RevenueCat.requirePro")(function* requirePro(
    ctx: Parameters<typeof isPro>[0],
    userId: string
) {
    if (!(yield* isPro(ctx, userId))) {
        return yield* new ProRequired();
    }
});

const subscriberUrl = (appUserId: string) => `${SUBSCRIBERS_URL}/${encodeURIComponent(appUserId)}`;

const isOk = (status: number) => status >= 200 && status < 300;

// True once RevenueCat has no such customer: a 200 only queues the delete.
export const eraseUpstreamCustomer = Effect.fn("RevenueCat.eraseUpstreamCustomer")(function* eraseUpstreamCustomer(
    appUserId: string
) {
    const secretKey = yield* revenueCatSecretKey;
    if (Option.isNone(secretKey)) {
        return yield* new RevenueCatError({ operation: "eraseCustomer", reason: "unconfigured" });
    }
    const response = yield* HttpClient.execute(
        HttpClientRequest.delete(subscriberUrl(appUserId)).pipe(HttpClientRequest.bearerToken(secretKey.value))
    ).pipe(
        Effect.timeout(REVENUECAT_TIMEOUT),
        Effect.catchTags({
            HttpClientError: (cause) => new RevenueCatError({ cause, operation: "eraseCustomer", reason: "transport" }),
            TimeoutError: (cause) => new RevenueCatError({ cause, operation: "eraseCustomer", reason: "transport" }),
        })
    );
    if (!isOk(response.status) && response.status !== 404) {
        return yield* new RevenueCatError({ operation: "eraseCustomer", reason: "status", status: response.status });
    }
    return response.status === 404;
});

const SubscriberResponse = Schema.Struct({ subscriber: Schema.Record(Schema.String, Schema.Unknown) });

const decodeSubscriberResponse = HttpIncomingMessage.schemaBodyJson(SubscriberResponse);

const grantTransport = (cause: unknown) =>
    new RevenueCatError({ cause, operation: "grantPromotional", reason: "transport" });

export const grantPromotional = Effect.fn("RevenueCat.grantPromotional")(function* grantPromotional(
    appUserId: string,
    endsAtMs: number
) {
    const secretKey = yield* revenueCatSecretKey;
    if (Option.isNone(secretKey)) {
        return yield* new RevenueCatError({ operation: "grantPromotional", reason: "unconfigured" });
    }
    const { subscriber } = yield* Effect.gen(function* promotionalGrant() {
        const response = yield* HttpClient.execute(
            HttpClientRequest.post(`${subscriberUrl(appUserId)}/entitlements/${PRO_ENTITLEMENT_ID}/promotional`).pipe(
                HttpClientRequest.bearerToken(secretKey.value),
                HttpClientRequest.bodyJsonUnsafe({ end_time_ms: Math.round(endsAtMs) })
            )
        );
        if (!isOk(response.status)) {
            return yield* new RevenueCatError({
                operation: "grantPromotional",
                reason: "status",
                status: response.status,
            });
        }
        return yield* decodeSubscriberResponse(response);
    }).pipe(
        Effect.timeout(REVENUECAT_TIMEOUT),
        afterUpstreamWrite(appUserId),
        Effect.catchTags({
            HttpClientError: grantTransport,
            SchemaError: grantTransport,
            TimeoutError: grantTransport,
        })
    );
    return subscriber;
});

const labelUnsent = (cause: unknown) => Console.warn("[revenuecat] subscriber attributes not set", cause);

const postAttributes = Effect.fn("RevenueCat.postAttributes")(function* postAttributes(
    appUserId: string,
    attributes: Readonly<Record<string, { value: string }>>
) {
    const secretKey = yield* revenueCatSecretKey;
    if (Option.isNone(secretKey)) {
        return;
    }
    yield* HttpClient.execute(
        HttpClientRequest.post(`${subscriberUrl(appUserId)}/attributes`).pipe(
            HttpClientRequest.bearerToken(secretKey.value),
            HttpClientRequest.bodyJsonUnsafe({ attributes })
        )
    ).pipe(
        Effect.timeout(REVENUECAT_TIMEOUT),
        // Before the fallbacks, so a timed-out or 5xx write still queues the delayed recheck.
        afterUpstreamWrite(appUserId, unsettled),
        Effect.flatMap((response) => (isOk(response.status) ? Effect.void : labelUnsent(response.status))),
        Effect.catchTags({ HttpClientError: labelUnsent, TimeoutError: labelUnsent })
    );
});

export const labelPromotional = Effect.fn("RevenueCat.labelPromotional")(function* labelPromotional(
    appUserId: string,
    reason: string
) {
    yield* postAttributes(appUserId, { promo_reason: { value: reason } });
});

/** RevenueCat's reserved attribution keys, so its charts can split web purchases by campaign. */
export const labelCampaign = Effect.fn("RevenueCat.labelCampaign")(function* labelCampaign(
    appUserId: string,
    campaign: Campaign & { readonly from?: string | undefined }
) {
    const tags = {
        $ad: campaign.utm_content,
        $campaign: campaign.utm_campaign,
        $keyword: campaign.utm_term,
        $mediaSource: campaign.utm_source,
        paywall_trigger: campaign.from,
        utm_medium: campaign.utm_medium,
    };
    const attributes = Object.fromEntries(
        Object.entries(tags).flatMap(([key, value]) => (value ? [[key, { value }] as const] : []))
    );
    if (Object.keys(attributes).length > 0) {
        yield* postAttributes(appUserId, attributes);
    }
});

const isListing = Schema.is(Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Unknown)));

/** Whether an authoritative payload still lists the entitlement at all, expired or not. */
export function listsEntitlement(subscriber: { readonly entitlements?: unknown }, entitlement: Entitlement) {
    const listed = subscriber.entitlements;
    return isListing(listed) && Object.hasOwn(listed, entitlement);
}

export const syncLimiter = new RateLimiter(components.rateLimiter, {
    billing: { capacity: 30, kind: "token bucket", period: HOUR, rate: 30 },
    revenuecatSync: { capacity: 12, kind: "token bucket", period: HOUR, rate: 12 },
});

const subscriberUnread = (error: HttpClientError | Cause.TimeoutError) =>
    Console.warn("[revenuecat] subscriber read failed", error).pipe(Effect.as(null));

// A thrown fetch or decode means the store did not answer, like a non-2xx; only those two are caught here.
export const storeSubscriber = Effect.fn("RevenueCat.storeSubscriber")(function* storeSubscriber(
    appUserId: string,
    recoveryErrors = false
) {
    const secretKey = yield* revenueCatSecretKey;
    if (Option.isNone(secretKey)) {
        return null;
    }
    return yield* HttpClient.execute(
        HttpClientRequest.get(subscriberUrl(appUserId)).pipe(HttpClientRequest.bearerToken(secretKey.value))
    ).pipe(
        Effect.flatMap((response) =>
            Effect.gen(function* readSubscriber() {
                const subscriber = isOk(response.status)
                    ? (yield* decodeSubscriberResponse(response)).subscriber
                    : null;
                return { status: response.status, subscriber };
            })
        ),
        Effect.timeout(REVENUECAT_TIMEOUT),
        // RevenueCat's GET creates a missing customer, so it counts as a write, and a stalled body counts as failed.
        afterUpstreamWrite(appUserId, unsettled),
        Effect.flatMap(({ status, subscriber }) =>
            recoveryErrors
                ? providerFailure({ reason: "status", status }, Effect.succeed(subscriber))
                : Effect.succeed(subscriber)
        ),
        Effect.catchTags({
            HttpClientError: recoveryErrors ? () => recoveryError("UNAVAILABLE") : subscriberUnread,
            SchemaError: () => (recoveryErrors ? recoveryError("UNAVAILABLE") : Effect.succeed(null)),
            TimeoutError: recoveryErrors ? () => recoveryError("UNAVAILABLE") : subscriberUnread,
        })
    );
});
