import { PRO_ENTITLEMENT_ID } from "@outlayr/money/contract";
import { Entitlement, planOfProduct } from "@outlayr/money/pro-catalog";
import type { RevenueCatSubscriber } from "convex-revenuecat";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    ActionCtx,
    Auth,
    DatabaseReader,
    MutationCtx,
    MutationRunner,
    QueryCtx,
    QueryRunner,
    Scheduler,
} from "./_generated/services";
import analyticsChoicesTable from "./_generated/tables/analyticsChoices";
import accountDeletionSpec from "./accountDeletion.spec";
import { setPlanCheck, sharesAnalytics } from "./lib/analyticsSharing";
import { optionalBillingId } from "./lib/auth";
import { revenueCatSecretKey } from "./lib/config";
import { outboundHttp } from "./lib/http";
import { afterUpstreamWrite, unsettled } from "./lib/lateWrites";
import { stateOf } from "./lib/mailState";
import { capturePostHogEvent } from "./lib/posthog";
import { refreshContact } from "./lib/productNews";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";
import { liveUser, refuseWhileDeleting } from "./lib/syncGuards";
import mailSpec from "./mail.spec";
import { eventUuid, followsTrial, planEventBody, planProperties, subscriptionCapture, trialOf } from "./proAnalytics";
import type { SubscriptionWebhook } from "./proAnalytics";
import { forgetRevokedGrant } from "./referrals";
import referralsSpec from "./referrals.spec";
import { grantedPro, isPro, listsEntitlement, revenuecat, storeSubscriber, syncLimiter } from "./revenuecat";
import spec from "./revenuecat.spec";
import { catalogPrice } from "./stripe";

const refs = refsTo({
    accountDeletion: accountDeletionSpec,
    mail: mailSpec,
    referrals: referralsSpec,
    revenuecat: spec,
});

const decodeSubscriber = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const encodeSubscriber = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

const PLAN_CAPTURE_TIMEOUT = Duration.seconds(5);
const PLAN_CHECK_DELAY_MS = Duration.toMillis(Duration.minutes(5));
const REPORT_PAGE = 200;

const mirrorSubscriber = FunctionImpl.make(
    spec,
    "mirrorSubscriber",
    Effect.fn("RevenueCat.mirrorSubscriber")(function* mirrorSubscriber(args) {
        if ((yield* liveUser(args.appUserId)) === null) {
            return false;
        }
        const ctx = yield* MutationCtx;
        // SAFETY: the component writes this blob from its own `RevenueCatSubscriber`.
        const subscriber = decodeSubscriber(args.subscriber) as RevenueCatSubscriber;
        // `syncSubscriber` never removes, and a revoked entitlement is absent rather than expired, so the mirror is
        // cleared when it disagrees. The re-sync below runs in the same transaction.
        const unlisted = Entitlement.literals.filter((entitlementId) => !listsEntitlement(subscriber, entitlementId));
        const stale = yield* Effect.promise(() =>
            Promise.all(
                unlisted.map((entitlementId) =>
                    revenuecat.getEntitlement(ctx, { appUserId: args.appUserId, entitlementId })
                )
            )
        );
        if (stale.some((row) => row !== null)) {
            for (const row of stale) {
                if (row?.entitlementId === PRO_ENTITLEMENT_ID) {
                    yield* forgetRevokedGrant(row);
                }
            }
            yield* Effect.promise(() => revenuecat.deleteCustomer(ctx, { appUserId: args.appUserId }));
        }
        yield* Effect.promise(() => revenuecat.syncSubscriber(ctx, { appUserId: args.appUserId, subscriber }));
        return yield* isPro(ctx, args.appUserId);
    }, Effect.orDie)
);

const mirroredEntitlement = FunctionImpl.make(
    spec,
    "mirroredEntitlement",
    Effect.fn("RevenueCat.mirroredEntitlement")(function* mirroredEntitlement({ appUserId }) {
        const ctx = yield* QueryCtx;
        return yield* isPro(ctx, appUserId);
    }, Effect.orDie)
);

const sessionUserId = FunctionImpl.make(
    spec,
    "sessionUserId",
    Effect.fn("RevenueCat.sessionUserId")(function* sessionUserId() {
        const ctx = yield* QueryCtx;
        return yield* optionalBillingId(ctx);
    }, Effect.orDie)
);

const planReport = FunctionImpl.make(
    spec,
    "planReport",
    Effect.fn("RevenueCat.planReport")(
        function* planReport({ appUserId }) {
            yield* refuseWhileDeleting(appUserId);
            if (!(yield* sharesAnalytics(appUserId))) {
                return null;
            }
            const ctx = yield* QueryCtx;
            const active = yield* Effect.promise(() => revenuecat.getActiveEntitlements(ctx, { appUserId }));
            const entitlement = active.find(({ entitlementId }) => entitlementId === PRO_ENTITLEMENT_ID) ?? null;
            if (entitlement === null) {
                return planProperties(null, null, yield* grantedPro(ctx, appUserId));
            }
            const subscriptions = yield* Effect.promise(() => revenuecat.getActiveSubscriptions(ctx, { appUserId }));
            // A Play subscription key can omit the base plan in the entitlement's productId.
            const subscription =
                subscriptions.find(({ productId }) => productId === entitlement.productId) ??
                subscriptions.find(({ entitlementIds }) => entitlementIds?.includes(PRO_ENTITLEMENT_ID)) ??
                null;
            return planProperties(entitlement, subscription, false);
        },
        Effect.catchTags({ AccountDeleting: () => Effect.succeed(null) }),
        Effect.orDie
    )
);

// An expiration webhook can arrive after both transition snapshots already exclude the entitlement.
// Read and schedule in one transaction so an older report cannot replace a renewed subscription's check.
const preparePlanReport = FunctionImpl.make(
    spec,
    "preparePlanReport",
    Effect.fn("RevenueCat.preparePlanReport")(function* preparePlanReport({ appUserId }) {
        const { runQuery } = yield* QueryRunner;
        const report = yield* runQuery(refs.internal.revenuecat.planReport, { appUserId });
        // Product news follows the plan with Share analytics off too, when there is no report.
        const newsPlan = (yield* stateOf(appUserId))?.newsPlan;
        if (newsPlan && newsPlan !== ((yield* isPro(yield* MutationCtx, appUserId)) ? "pro" : "free")) {
            yield* refreshContact(appUserId);
        }
        const expiry = report?.pro_expires_at;
        yield* setPlanCheck(
            yield* MutationCtx,
            appUserId,
            expiry == null ? null : Date.parse(expiry) + PLAN_CHECK_DELAY_MS
        );
        return report;
    }, Effect.orDie)
);

const unsent = (what: string) => (cause: unknown) =>
    Console.warn(`[revenuecat] ${what} not sent to PostHog`, cause).pipe(Effect.as(false));

// A capture tied to a person, so a deletion that starts meanwhile still erases what lands upstream.
const captureForUser = (appUserId: string, what: string, event: Parameters<typeof capturePostHogEvent>[0]) =>
    capturePostHogEvent(event, PLAN_CAPTURE_TIMEOUT).pipe(
        afterUpstreamWrite(appUserId, (sent: Option.Option<{ readonly status: number }>) =>
            Option.exists(sent, unsettled)
        ),
        Effect.provide(outboundHttp),
        Effect.flatMap(
            Option.match({
                onNone: () => unsent(what)("POSTHOG_PROJECT_TOKEN is not set"),
                onSome: ({ status }) => (status >= 200 && status < 300 ? Effect.succeed(true) : unsent(what)(status)),
            })
        ),
        Effect.catchTags({
            ConfigError: unsent(what),
            HttpClientError: unsent(what),
            HttpBodyError: unsent(what),
            TimeoutError: unsent(what),
        })
    );

const reportPlan = FunctionImpl.make(
    spec,
    "reportPlan",
    Effect.fn("RevenueCat.reportPlan")(function* reportPlan({ appUserId }) {
        const { runMutation } = yield* MutationRunner;
        const report = yield* runMutation(refs.internal.revenuecat.preparePlanReport, { appUserId });
        if (report === null) {
            return false;
        }
        return yield* captureForUser(appUserId, "plan", {
            distinct_id: appUserId,
            event: "$set",
            properties: planEventBody(report),
        });
    }, Effect.orDie)
);

const subscriptionReport = FunctionImpl.make(
    spec,
    "subscriptionReport",
    Effect.fn("RevenueCat.subscriptionReport")(
        function* subscriptionReport({ webhook }) {
            const appUserId = webhook.app_user_id;
            yield* refuseWhileDeleting(appUserId);
            if (!(yield* sharesAnalytics(appUserId))) {
                return null;
            }
            if (!followsTrial(webhook)) {
                return subscriptionCapture(webhook, null);
            }
            const ctx = yield* QueryCtx;
            // The component keeps 30 days of webhooks, longer than any trial, so the trial's purchase is still there.
            const prior = yield* Effect.promise(() =>
                ctx.runQuery(components.revenuecat.webhookEvents.listByUser, { appUserId, limit: 200 })
            );
            return subscriptionCapture(
                webhook,
                trialOf(
                    webhook,
                    prior.map(({ payload }) => payload)
                )
            );
        },
        Effect.catchTags({ AccountDeleting: () => Effect.succeed(null) }),
        Effect.orDie
    )
);

// RevenueCat can name a web purchase by its Stripe price id, so only the price's lookup key says what it is. A
// failed lookup still reports the event, without its plan.
const stripePlan = ({ store }: SubscriptionWebhook, id: string | null | undefined) =>
    store === "STRIPE" && id != null && planOfProduct(id) === null
        ? catalogPrice(id).pipe(
              Effect.map(({ plan }) => plan),
              Effect.provide(outboundHttp),
              Effect.catchCause((cause) =>
                  Console.warn("[revenuecat] Stripe plan lookup failed", cause).pipe(Effect.as(null))
              )
          )
        : Effect.succeed(null);

// The route schedules this only when the component processed the event the first time, so a retried delivery
// emits nothing. The uuid and $insert_id let PostHog drop a capture this action repeats itself.
const reportSubscriptionEvent = FunctionImpl.make(
    spec,
    "reportSubscriptionEvent",
    Effect.fn("RevenueCat.reportSubscriptionEvent")(function* reportSubscriptionEvent({ webhook }) {
        const { runQuery } = yield* QueryRunner;
        const report = yield* runQuery(refs.internal.revenuecat.subscriptionReport, { webhook });
        if (report === null) {
            return false;
        }
        const plan = (yield* stripePlan(webhook, webhook.product_id)) ?? report.properties;
        // Stripe names the plan a change moves to only by price.
        const next = yield* stripePlan(webhook, webhook.new_price_id);
        return yield* captureForUser(webhook.app_user_id, report.event, {
            distinct_id: webhook.app_user_id,
            event: report.event,
            properties: {
                ...report.properties,
                period: plan.period,
                tier: plan.tier,
                ...(next && { new_period: next.period, new_tier: next.tier }),
                $insert_id: webhook.id,
            },
            timestamp: DateTime.formatIso(DateTime.makeUnsafe(webhook.event_timestamp_ms)),
            uuid: eventUuid(yield* sha256Hex(`revenuecat:${webhook.id}`)),
        });
    }, Effect.orDie)
);

const entitlementActivated = FunctionImpl.make(
    spec,
    "entitlementActivated",
    Effect.fn("RevenueCat.entitlementActivated")(function* entitlementActivated(args) {
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.mail.claimPro, args);
        yield* scheduler.runAfter(Duration.zero, refs.internal.revenuecat.reportPlan, { appUserId: args.appUserId });
        return null;
    }, Effect.orDie)
);

const entitlementDeactivated = FunctionImpl.make(
    spec,
    "entitlementDeactivated",
    Effect.fn("RevenueCat.entitlementDeactivated")(function* entitlementDeactivated(args) {
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.referrals.revoked, args);
        yield* scheduler.runAfter(Duration.zero, refs.internal.revenuecat.reportPlan, { appUserId: args.appUserId });
        return null;
    }, Effect.orDie)
);

const reconcileFromStore = FunctionImpl.make(
    spec,
    "reconcileFromStore",
    Effect.fn("RevenueCat.reconcileFromStore")(function* reconcileFromStore({ appUserId }) {
        const { runQuery } = yield* QueryRunner;
        if (
            Option.isNone(yield* revenueCatSecretKey) ||
            !(yield* runQuery(refs.internal.accountDeletion.isLive, { userId: appUserId }))
        ) {
            return null;
        }
        const subscriber = yield* storeSubscriber(appUserId).pipe(Effect.provide(outboundHttp));
        if (subscriber !== null) {
            const { runMutation } = yield* MutationRunner;
            yield* runMutation(refs.internal.revenuecat.mirrorSubscriber, {
                appUserId,
                subscriber: encodeSubscriber(subscriber),
            });
        }
        return null;
    }, Effect.orDie)
);

const planReportUsers = FunctionImpl.make(
    spec,
    "planReportUsers",
    Effect.fn("RevenueCat.planReportUsers")(function* planReportUsers({ cursor }) {
        const page = yield* (yield* DatabaseReader)
            .table(analyticsChoicesTable)
            .index("by_userId")
            .paginate({ cursor, numItems: REPORT_PAGE });
        return {
            continueCursor: page.continueCursor,
            isDone: page.isDone,
            userIds: page.page.map(({ userId }) => userId),
        };
    }, Effect.orDie)
);

const backfillPlans = FunctionImpl.make(
    spec,
    "backfillPlans",
    Effect.fn("RevenueCat.backfillPlans")(function* backfillPlans({ cursor }) {
        const { runQuery } = yield* QueryRunner;
        const scheduler = yield* Scheduler;
        const page = yield* runQuery(refs.internal.revenuecat.planReportUsers, { cursor: cursor ?? null });
        for (const appUserId of new Set(page.userIds)) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.revenuecat.reportPlan, { appUserId });
        }
        if (!page.isDone) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.revenuecat.backfillPlans, {
                cursor: page.continueCursor,
            });
        }
        return null;
    }, Effect.orDie)
);

// The store is asked whenever possible: only it can remove an entitlement whose refund webhook was missed. The
// mirror is the fallback when it cannot be asked, since refusing would strand a customer the webhook covered.
const syncFromStore = FunctionImpl.make(
    spec,
    "syncFromStore",
    Effect.fn("RevenueCat.syncFromStore")(function* syncFromStore() {
        const ctx = yield* ActionCtx;
        const auth = yield* Auth;
        const { runQuery } = yield* QueryRunner;
        const { runMutation } = yield* MutationRunner;
        const identity = yield* auth.getUserIdentity.pipe(
            Effect.catchTags({ NoUserIdentityFoundError: () => Effect.succeed(null) })
        );
        if (identity === null) {
            return false;
        }
        const userId = yield* runQuery(refs.internal.revenuecat.sessionUserId, {});
        if (userId === null) {
            return false;
        }
        const mirrored = runQuery(refs.internal.revenuecat.mirroredEntitlement, { appUserId: userId });
        const allowed = yield* Effect.promise(() =>
            syncLimiter.limit(ctx, "revenuecatSync", { key: identity.tokenIdentifier })
        );
        // The limiter bounds the PostHog capture too, since a client can call this action in a loop.
        if (!allowed.ok) {
            return yield* mirrored;
        }
        const schedulePlanReport = (yield* Scheduler).runAfter(Duration.zero, refs.internal.revenuecat.reportPlan, {
            appUserId: userId,
        });
        if (Option.isNone(yield* revenueCatSecretKey)) {
            yield* schedulePlanReport;
            return yield* mirrored;
        }
        const subscriber = yield* storeSubscriber(userId).pipe(Effect.provide(outboundHttp));
        const pro =
            subscriber === null
                ? yield* mirrored
                : yield* runMutation(refs.internal.revenuecat.mirrorSubscriber, {
                      appUserId: userId,
                      subscriber: encodeSubscriber(subscriber),
                  });
        yield* schedulePlanReport;
        return pro;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(mirrorSubscriber),
    Layer.provide(mirroredEntitlement),
    Layer.provide(sessionUserId),
    Layer.provide(planReport),
    Layer.provide(preparePlanReport),
    Layer.provide(reportPlan),
    Layer.provide(entitlementActivated),
    Layer.provide(entitlementDeactivated),
    Layer.provide(reconcileFromStore),
    Layer.provide(planReportUsers),
    Layer.provide(backfillPlans),
    Layer.provide(syncFromStore),
    Layer.provide(subscriptionReport),
    Layer.provide(reportSubscriptionEvent),
    GroupImpl.finalize
);
