import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { optionalBillingId } from "./lib/auth";
import { changeIdsIn, historyOf } from "./lib/oriHistory";
import { oriPersistence } from "./oriChats.persistence";

/** Where a chat is kept. Every read and write is limited to `userId`. One per request. */
export const oriChats = (ctx: ActionCtx, userId: string) => oriPersistence(ctx, userId, changeIdsIn);

/** A run is opened a moment before the log of its reply. */
const LOG_GRACE = Duration.seconds(20);

/**
 * The reply being written in a chat, if any. The process writing one can die and leave its run open for good, so the
 * log has the last word: a run it no longer follows is closed here, and the chat is free again.
 */
export const liveRun = Effect.fn("OriStores.liveRun")(function* liveRun(
    ctx: ActionCtx,
    { runs }: ReturnType<typeof oriChats>["stores"],
    { threadId, userId }: { readonly threadId: string; readonly userId: string }
) {
    const run = yield* Effect.promise(() => runs.findActiveRun(threadId));
    if (run === null) {
        return null;
    }
    const { runId } = run;
    const logOf = (owner: string) =>
        Effect.promise(() =>
            ctx.runQuery(internal.oriStreamLog.read, { after: Number.MAX_SAFE_INTEGER, runId, userId: owner })
        );
    // A guest's log can reach the account long after its chat. The guest's is read first, or one that moves between the
    // two reads would be in neither.
    const guestId = yield* Effect.promise(() => ctx.runQuery(internal.oriChats.guestOf, { threadId, userId }));
    const log = (guestId === null ? null : yield* logOf(guestId)) ?? (yield* logOf(userId));
    const now = yield* Clock.currentTimeMillis;
    const live = log === null ? now - run.startedAt < Duration.toMillis(LOG_GRACE) : !log.ended && log.leaseUntil > now;
    if (live) {
        return run;
    }
    // It may have ended between the two reads.
    if ((yield* Effect.promise(() => runs.get(runId)))?.status === "running") {
        yield* Effect.promise(() => runs.update(runId, { finishedAt: now, status: "failed" }));
    }
    return null;
});

export const chatHistory = Effect.fn("OriStores.chatHistory")(function* chatHistory(ctx: ActionCtx, chatId: string) {
    const userId = yield* optionalBillingId(ctx);
    if (userId === null) {
        return historyOf([]);
    }
    return historyOf(yield* Effect.promise(() => oriChats(ctx, userId).stores.messages.loadThread(chatId)));
});
