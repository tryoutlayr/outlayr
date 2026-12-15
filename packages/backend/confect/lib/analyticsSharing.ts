import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { internal } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import type { MutationCtx } from "../../convex/_generated/server";
import type { Id } from "../_generated/id";
import { DatabaseReader } from "../_generated/services";
import analyticsChoicesTable from "../_generated/tables/analyticsChoices";
import { postHogCaptureConfig } from "./config";
import { refuseWhileDeleting } from "./syncGuards";

// An app-open store sync can report first and replace this fallback with the actual expiry check.
const INITIAL_PLAN_DELAY_MS = Duration.toMillis(Duration.seconds(10));
const MAX_CRASH_CHOICES = 50;

const choicesFor = Effect.fn("AnalyticsChoices.choicesFor")(function* choicesFor(userId: string, limit?: number) {
    const choices = (yield* DatabaseReader)
        .table(analyticsChoicesTable)
        .index("by_userId", (q) => q.eq("userId", userId));
    return yield* limit === undefined ? choices.collect() : choices.take(limit);
});

// No row means no device ever consented, so sharing needs at least one row and no dissent.
export const sharesAnalytics = Effect.fn("AnalyticsChoices.sharesAnalytics")(function* sharesAnalytics(userId: string) {
    const rows = yield* choicesFor(userId);
    return rows.length > 0 && rows.every((row) => row.share);
});

// Older apps never reported a crash choice, so a missing choice vetoes linking too.
export const linksCrashReports = Effect.fn("AnalyticsChoices.linksCrashReports")(function* linksCrashReports(
    userId: string
) {
    const rows = yield* choicesFor(userId, MAX_CRASH_CHOICES + 1);
    return (
        rows.length > 0 &&
        rows.length <= MAX_CRASH_CHOICES &&
        rows.every((row) => row.crash === true) &&
        (yield* Effect.isSuccess(refuseWhileDeleting(userId)))
    );
});

const isPending = Effect.fn("AnalyticsChoices.isPending")(function* isPending(
    ctx: MutationCtx,
    check: Doc<"planChecks">
) {
    const job = yield* Effect.promise(() => ctx.db.system.get("_scheduled_functions", check.scheduledId));
    return job?.state.kind === "pending";
});

export const removePlanCheck = Effect.fn("AnalyticsChoices.removePlanCheck")(function* removePlanCheck(
    ctx: MutationCtx,
    check: Doc<"planChecks">
) {
    if (yield* isPending(ctx, check)) {
        yield* Effect.promise(() => ctx.scheduler.cancel(check.scheduledId));
    }
    yield* Effect.promise(() => ctx.db.delete("planChecks", check._id));
});

export const setPlanCheck = Effect.fn("AnalyticsChoices.setPlanCheck")(function* setPlanCheck(
    ctx: MutationCtx,
    userId: string,
    atMs: number | null
) {
    const check = yield* Effect.promise(() =>
        ctx.db
            .query("planChecks")
            .withIndex("by_userId", (q) => q.eq("userId", userId))
            .unique()
    );
    if (check !== null) {
        if (check.atMs === atMs && (yield* isPending(ctx, check))) {
            return;
        }
        yield* removePlanCheck(ctx, check);
    }
    if (atMs !== null) {
        const scheduledId = yield* Effect.promise((): Promise<Id<"_scheduled_functions">> =>
            ctx.scheduler.runAt(atMs, internal.revenuecat.reportPlan, { appUserId: userId })
        );
        yield* Effect.promise(() => ctx.db.insert("planChecks", { atMs, scheduledId, userId }));
    }
});

export const scheduleInitialPlan = Effect.fn("AnalyticsChoices.scheduleInitialPlan")(function* scheduleInitialPlan(
    ctx: MutationCtx,
    userId: string
) {
    const capture = yield* postHogCaptureConfig.pipe(Effect.option, Effect.map(Option.flatten));
    if (Option.isSome(capture)) {
        yield* setPlanCheck(ctx, userId, (yield* Clock.currentTimeMillis) + INITIAL_PLAN_DELAY_MS);
    }
});
