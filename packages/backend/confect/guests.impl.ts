import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import type { Doc } from "../convex/_generated/dataModel";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MutationCtx, MutationRunner, Scheduler } from "./_generated/services";
import { forgetUsage } from "./accountDeletion";
import { findLink, writerOf } from "./guestLinks";
import spec from "./guests.spec";
import { purgeUserBatch } from "./lib/account";
import { authLimiter, emailBucketForgetDelayMs } from "./lib/authLimits";
import { convexSiteUrl } from "./lib/config";
import { GUEST_BUCKET_REFILL_MS, guestLimiter } from "./lib/guestLimits";
import { outboundHttp } from "./lib/http";
import { captureBackendAlert, erasePostHogPerson } from "./lib/posthog";
import { refsTo } from "./lib/refsTo";
import { moveChats, moveLogs } from "./oriGuestMove";
import { eraseUpstreamCustomer, revenuecat } from "./revenuecat";

const refs = refsTo({ guests: spec });

const BACKOFF_ATTEMPTS = 20;
const RETIRE_MAX_DELAY_MINUTES = 360;
const STUCK_RETRY_DELAY = Duration.days(1);
const FINAL_SWEEP_DELAY = Duration.hours(3);
/** Longer than any request the guest had under way can run: Convex stops an action after 10 minutes. */
const LINK_LIFETIME_MS = Duration.toMillis(Duration.hours(1));
const RESUME_BATCH = 100;

// An unconfigured deployment has nothing upstream to erase, so only a real failure is retried.
const settled = (label: string) => (error: { readonly reason: string }) =>
    error.reason === "unconfigured"
        ? Effect.succeed(true)
        : Console.warn(`[guests] ${label} not erased`, error).pipe(Effect.as(false));

const retireIn = Effect.fn("Guests.retireIn")(function* retireIn(
    delay: Duration.Duration,
    { attempt, guestId }: { readonly attempt: number; readonly guestId: string }
) {
    const jobId = yield* (yield* Scheduler).runAfter(delay, refs.internal.guests.retire, { attempt, guestId });
    return { attempt, jobId };
});

// The only way a guest's data reaches an account. Better Auth calls it with both sessions in hand and then deletes the
// guest, so the sign-in waits for this one transaction: past it, everything is recorded and queued.
const link = FunctionImpl.make(
    spec,
    "link",
    Effect.fn("Guests.link")(function* link({ accountId, guestId }) {
        const { db } = yield* MutationCtx;
        // Two sign-ins at once: the first one has the guest.
        if ((yield* findLink(db, guestId)) !== null) {
            return null;
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.guests.forget, { guestId });
        const retirement = yield* retireIn(Duration.zero, { attempt: 0, guestId });
        yield* Effect.promise(() => db.insert("guestLinks", { accountId, guestId, retirement, unwanted: false }));
        return null;
    }, Effect.orDie)
);

// Starts as the guest signs in to a real account. RevenueCat queues the delete, so it repeats until a 404
// confirms it, and each pass sweeps the mirror again: the TRANSFER webhook from the device's sync can recreate the
// guest there.
const retire = FunctionImpl.make(
    spec,
    "retire",
    Effect.fn("Guests.retire")(function* retire({ attempt = 0, guestId }) {
        const eraseCustomer = eraseUpstreamCustomer(guestId).pipe(
            Effect.catchTags({ RevenueCatError: settled("customer") })
        );
        const eraseAnalytics = erasePostHogPerson(guestId).pipe(
            Effect.as(true),
            Effect.catchTags({ PostHogError: settled("analytics") })
        );
        const [customer, analytics] = yield* Effect.all([eraseCustomer, eraseAnalytics], {
            concurrency: "unbounded",
        }).pipe(Effect.provide(outboundHttp));
        const { runMutation } = yield* MutationRunner;
        const data = yield* runMutation(refs.internal.guests.forget, { guestId }).pipe(
            Effect.as(true),
            Effect.catchCause((cause) =>
                Console.warn("[guests] data not handed over or erased", cause).pipe(Effect.as(false))
            )
        );
        const confirmed = customer && analytics && data;
        yield* runMutation(refs.internal.guests.settleRetirement, { attempt, confirmed, guestId });
        if (!confirmed && attempt + 1 === BACKOFF_ATTEMPTS) {
            yield* Console.error("[guests] retirement still failing, retrying daily", {
                analytics,
                customer,
                data,
                guestId,
            });
            yield* captureBackendAlert("guest_retirement_stuck", { analytics, customer, data });
        }
        return null;
    }, Effect.orDie)
);

// One transaction queues what follows a pass and notes it on the link, so a noted job that has ended is one that died.
// A guest retired before links existed has none, and goes on by these jobs alone.
const settleRetirement = FunctionImpl.make(
    spec,
    "settleRetirement",
    Effect.fn("Guests.settleRetirement")(function* settleRetirement({ attempt, confirmed, guestId }) {
        const { db } = yield* MutationCtx;
        let retirement: Doc<"guestLinks">["retirement"] = null;
        if (confirmed) {
            // A TRANSFER webhook sent just before the delete landed can arrive later, through RevenueCat's retries too.
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(FINAL_SWEEP_DELAY, refs.internal.guests.forget, { guestId });
        } else {
            const next = attempt + 1;
            const delay =
                next < BACKOFF_ATTEMPTS
                    ? Duration.minutes(Math.min(2 ** attempt, RETIRE_MAX_DELAY_MINUTES))
                    : STUCK_RETRY_DELAY;
            retirement = yield* retireIn(delay, { attempt: next, guestId });
        }
        const found = yield* findLink(db, guestId);
        if (found !== null) {
            yield* Effect.promise(() => db.patch(found._id, { retirement }));
        }
        return null;
    }, Effect.orDie)
);

const forget = FunctionImpl.make(
    spec,
    "forget",
    Effect.fn("Guests.forget")(function* forget({ guestId }) {
        const ctx = yield* MutationCtx;
        const scheduler = yield* Scheduler;
        const goOn = scheduler.runAfter(Duration.zero, refs.internal.guests.forget, { guestId }).pipe(Effect.as(null));
        const found = yield* findLink(ctx.db, guestId);
        const { accountId } = found ?? {};
        // First, and in every pass: nothing below may run while the account is still owed a chat. A pass that fails
        // here erases nothing.
        if (accountId !== undefined && (yield* writerOf(ctx, guestId))?.userId === accountId) {
            const move = { accountId, guestId };
            if (!(yield* moveChats(ctx, move)) || !(yield* moveLogs(ctx, move))) {
                return yield* goOn;
            }
        }
        yield* Effect.promise(() => revenuecat.deleteCustomer(ctx, { appUserId: guestId }));
        const { done } = yield* purgeUserBatch(ctx, guestId);
        if (!done) {
            return yield* goOn;
        }
        // Convex keys a caller as `${issuer}|${subject}`, and Better Auth's Convex token uses the site URL and user id.
        const issuer = Option.getOrUndefined(yield* convexSiteUrl);
        yield* forgetUsage(guestId, issuer === undefined ? undefined : `${issuer}|${guestId}`);
        if (found?.retirement === null && (yield* Clock.currentTimeMillis) - found._creationTime > LINK_LIFETIME_MS) {
            yield* Effect.promise(() => ctx.db.delete(found._id));
        }
        return null;
    }, Effect.orDie)
);

// Convex never runs an action again, so a retirement whose job died waits here for someone to start it.
const resumeLinks = FunctionImpl.make(
    spec,
    "resumeLinks",
    Effect.fn("Guests.resumeLinks")(function* resumeLinks() {
        const { db } = yield* MutationCtx;
        const links = yield* Effect.promise(() => db.query("guestLinks").take(RESUME_BATCH));
        const scheduler = yield* Scheduler;
        for (const { _id, guestId, retirement } of links) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.guests.forget, { guestId });
            if (retirement === null) {
                continue;
            }
            const { attempt, jobId } = retirement;
            const job = yield* Effect.promise(() => db.system.get("_scheduled_functions", jobId));
            if (job?.state.kind !== "pending" && job?.state.kind !== "inProgress") {
                const resumed = yield* retireIn(Duration.zero, { attempt, guestId });
                yield* Effect.promise(() => db.patch(_id, { retirement: resumed }));
            }
        }
        return null;
    }, Effect.orDie)
);

// Every allowed guest sign-in schedules this, so only the job after the caller's last one finds the bucket refilled.
const forgetCaller = FunctionImpl.make(
    spec,
    "forgetCaller",
    Effect.fn("Guests.forgetCaller")(function* forgetCaller({ key }) {
        const ctx = yield* MutationCtx;
        const { ts } = yield* Effect.promise(() => guestLimiter.getValue(ctx, "guestSignInPerCaller", { key }));
        const now = yield* Clock.currentTimeMillis;
        if (now - ts >= GUEST_BUCKET_REFILL_MS) {
            yield* Effect.promise(() => guestLimiter.reset(ctx, "guestSignInPerCaller", { key }));
        }
        return null;
    }, Effect.orDie)
);

// Each spend or refund moves the refill time, so schedule cleanup in the same transaction as the write.
const spendEmailCaller = FunctionImpl.make(
    spec,
    "spendEmailCaller",
    Effect.fn("Guests.spendEmailCaller")(function* spendEmailCaller({ key, name, refund }) {
        const ctx = yield* MutationCtx;
        const ok = refund
            ? yield* Effect.promise(() => authLimiter.credit(ctx, name, { key })).pipe(Effect.as(true))
            : (yield* Effect.promise(() => authLimiter.limit(ctx, name, { key }))).ok;
        if (ok) {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(
                Duration.millis(emailBucketForgetDelayMs(name)),
                refs.internal.guests.forgetEmailCaller,
                { key, name }
            );
        }
        return ok;
    }, Effect.orDie)
);

// An earlier job must leave a caller or address bucket alone if a later write moved its refill time.
const forgetEmailCaller = FunctionImpl.make(
    spec,
    "forgetEmailCaller",
    Effect.fn("Guests.forgetEmailCaller")(function* forgetEmailCaller({ key, name }) {
        const ctx = yield* MutationCtx;
        const { ts } = yield* Effect.promise(() => authLimiter.getValue(ctx, name, { key }));
        const now = yield* Clock.currentTimeMillis;
        if (now - ts >= emailBucketForgetDelayMs(name)) {
            yield* Effect.promise(() => authLimiter.reset(ctx, name, { key }));
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(link),
    Layer.provide(resumeLinks),
    Layer.provide(retire),
    Layer.provide(settleRetirement),
    Layer.provide(forget),
    Layer.provide(forgetCaller),
    Layer.provide(spendEmailCaller),
    Layer.provide(forgetEmailCaller),
    GroupImpl.finalize
);
