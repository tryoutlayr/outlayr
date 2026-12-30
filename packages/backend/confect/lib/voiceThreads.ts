import * as Effect from "effect/Effect";

import type { Id } from "../../convex/_generated/dataModel";
import type { MutationCtx } from "../../convex/_generated/server";

// Apart from `voiceEntry`, whose models an erase has no use for.
export const DELETE_BATCH = 200;

// Bound the number of unused stream credits one thread can hold.
export const MAX_STREAM_CREDITS = 20;

export const clearStreamCredits = Effect.fn("VoiceEntry.clearStreamCredits")(function* clearStreamCredits(
    db: MutationCtx["db"],
    threadId: string
) {
    const credits = yield* Effect.promise(() =>
        db
            .query("voiceStreamCredits")
            .withIndex("by_threadId", (q) => q.eq("threadId", threadId))
            .take(MAX_STREAM_CREDITS)
    );
    for (const credit of credits) {
        yield* Effect.promise(() => db.delete(credit._id));
    }
});

export const forgetCaptures = Effect.fn("VoiceEntry.forgetCaptures")(function* forgetCaptures(
    db: MutationCtx["db"],
    userId: string,
    before = Number.MAX_VALUE
) {
    const captures = yield* Effect.promise(() =>
        db
            .query("voiceCaptures")
            .withIndex("by_userId_and_captureId", (q) => q.eq("userId", userId))
            .filter((q) => q.lt(q.field("_creationTime"), before))
            .take(DELETE_BATCH)
    );
    for (const capture of captures) {
        yield* Effect.promise(() => db.delete(capture._id));
    }
    return captures.length < DELETE_BATCH;
});

export const deleteThreadBatch = Effect.fn("VoiceEntry.deleteThreadBatch")(function* deleteThreadBatch(
    db: MutationCtx["db"],
    threadId: Id<"voiceThreads">
) {
    const turns = yield* Effect.promise(() =>
        db
            .query("voiceTurns")
            .withIndex("by_threadId_and_order", (q) => q.eq("threadId", threadId))
            .take(DELETE_BATCH)
    );
    for (const turn of turns) {
        yield* Effect.promise(() => db.delete(turn._id));
    }
    if (turns.length === DELETE_BATCH) {
        return false;
    }
    yield* Effect.promise(() => db.delete(threadId));
    yield* clearStreamCredits(db, threadId);
    return true;
});
