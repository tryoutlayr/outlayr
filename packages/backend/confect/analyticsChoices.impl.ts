import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx } from "./_generated/services";
import analyticsChoicesTable from "./_generated/tables/analyticsChoices";
import spec, { SharedBy } from "./analyticsChoices.spec";
import { MAX_ID_LENGTH } from "./captureLookup.spec";
import { linksCrashReports, scheduleInitialPlan, setPlanCheck, sharesAnalytics } from "./lib/analyticsSharing";
import { requireUserId } from "./lib/auth";
import { dieAsConvexError } from "./lib/convexError";
import { refuseWhileDeleting } from "./lib/syncGuards";

const nullOnMissing = { GetByIndexFailure: () => Effect.succeed(null) } as const;

const decodeSharedBy = Schema.decodeUnknownOption(SharedBy);

const choiceFor = Effect.fn("AnalyticsChoices.choiceFor")(function* choiceFor(
    userId: string,
    deviceId: string,
    profileId: string
) {
    const reader = yield* DatabaseReader;
    return yield* reader
        .table(analyticsChoicesTable)
        .get("by_user_device_and_profile", userId, deviceId, profileId)
        .pipe(Effect.catchTags(nullOnMissing));
});

const set = FunctionImpl.make(
    spec,
    "set",
    Effect.fn("AnalyticsChoices.set")(
        function* set({ crash, deviceId, profileId, share }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            if ([deviceId, profileId].some((id) => id.length === 0 || id.length > MAX_ID_LENGTH)) {
                return false;
            }
            if (!(yield* Effect.isSuccess(refuseWhileDeleting(userId)))) {
                return false;
            }
            const existing = yield* choiceFor(userId, deviceId, profileId);
            const shareChanged = existing?.share !== share;
            if (!shareChanged && (crash === undefined || existing?.crash === crash)) {
                return true;
            }
            const choices = (yield* DatabaseWriter).table(analyticsChoicesTable);
            const choice = crash === undefined ? { share } : { crash, share };
            yield* existing === null
                ? choices.insert({ ...choice, deviceId, profileId, userId })
                : choices.patch(existing._id, choice);
            if (!shareChanged) {
                return true;
            }
            if (!share) {
                yield* setPlanCheck(ctx, userId, null);
            } else if (existing === null) {
                // An additional yes cannot lift another device's veto or start an already shared plan.
                const rows = yield* (yield* DatabaseReader)
                    .table(analyticsChoicesTable)
                    .index("by_userId", (q) => q.eq("userId", userId))
                    .take(2);
                if (rows.length === 1) {
                    yield* scheduleInitialPlan(ctx, userId);
                }
            } else if (yield* sharesAnalytics(userId)) {
                yield* scheduleInitialPlan(ctx, userId);
            }
            return true;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const clear = FunctionImpl.make(
    spec,
    "clear",
    Effect.fn("AnalyticsChoices.clear")(
        function* clear({ deviceId }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            const rows = yield* (yield* DatabaseReader)
                .table(analyticsChoicesTable)
                .index("by_user_device_and_profile", (q) => q.eq("userId", userId).eq("deviceId", deviceId))
                .collect();
            const writer = yield* DatabaseWriter;
            for (const row of rows) {
                yield* writer.table(analyticsChoicesTable).delete(row._id);
            }
            if (!(yield* sharesAnalytics(userId))) {
                yield* setPlanCheck(ctx, userId, null);
            } else if (rows.some((row) => !row.share) && (yield* Effect.isSuccess(refuseWhileDeleting(userId)))) {
                yield* scheduleInitialPlan(ctx, userId);
            }
            return null;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const sharedBy = FunctionImpl.make(
    spec,
    "sharedBy",
    Effect.fn("AnalyticsChoices.sharedBy")(function* sharedBy({ userId }) {
        if (!(yield* sharesAnalytics(userId)) || !(yield* Effect.isSuccess(refuseWhileDeleting(userId)))) {
            return null;
        }
        const ctx = yield* QueryCtx;
        const user = yield* Effect.promise(() =>
            ctx.runQuery(components.betterAuth.adapter.findOne, {
                model: "user",
                where: [{ field: "_id", value: userId }],
            })
        );
        return Option.getOrNull(decodeSharedBy(user));
    }, Effect.orDie)
);

const crashReportUsers = FunctionImpl.make(
    spec,
    "crashReportUsers",
    Effect.fn("AnalyticsChoices.crashReportUsers")(function* crashReportUsers({ userIds }) {
        return yield* Effect.filter(new Set(userIds), linksCrashReports);
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(set),
    Layer.provide(clear),
    Layer.provide(sharedBy),
    Layer.provide(crashReportUsers),
    GroupImpl.finalize
);
