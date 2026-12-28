import * as Effect from "effect/Effect";

import { internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";

/** Bounded by a mutation's document budget. */
const ERASE_BATCH = 500;

/** Chunks go before their run, so a run that is only half erased is still found by the next call. */
export const eraseRuns = Effect.fn("OriStreamLog.eraseRuns")(function* eraseRuns(
    ctx: MutationCtx,
    runs: readonly Pick<Doc<"oriStreamRuns">, "_id">[]
) {
    let removed = 0;
    for (const { _id } of runs) {
        const budget = ERASE_BATCH - removed;
        const chunks = yield* Effect.promise(() =>
            ctx.db
                .query("oriStreamChunks")
                .withIndex("by_run_and_seq", (q) => q.eq("run", _id))
                .take(budget)
        );
        yield* Effect.promise(() => Promise.all(chunks.map((row) => ctx.db.delete(row._id))));
        removed += chunks.length;
        if (removed >= ERASE_BATCH) {
            return { done: false, removed };
        }
        yield* Effect.promise(() => ctx.db.delete(_id));
        removed += 1;
    }
    return { done: true, removed };
});

const eraseMatching = Effect.fn("OriStreamLog.eraseMatching")(function* eraseMatching(
    ctx: MutationCtx,
    find: () => Promise<Doc<"oriStreamRuns">[]>
) {
    const runs = yield* Effect.promise(find);
    const { done, removed } = yield* eraseRuns(ctx, runs);
    return { done: done && runs.length < ERASE_BATCH, removed };
});

/** For account deletion. One bounded batch: call again until `done`. A reply still being written stops by itself. */
export const eraseOriStreams = (ctx: MutationCtx, userId: string) =>
    eraseMatching(ctx, () =>
        ctx.db
            .query("oriStreamRuns")
            .withIndex("by_user_and_run", (q) => q.eq("userId", userId))
            .take(ERASE_BATCH)
    );

/** For a deleted chat. One call is enough: a log too long for one transaction goes on in the next. */
export const eraseOriThreadStreams = Effect.fn("OriStreamLog.eraseOriThreadStreams")(function* eraseOriThreadStreams(
    ctx: MutationCtx,
    { threadId, userId }: { threadId: string; userId: string }
): Effect.fn.Return<void> {
    const { done } = yield* eraseMatching(ctx, () =>
        ctx.db
            .query("oriStreamRuns")
            .withIndex("by_user_and_thread", (q) => q.eq("userId", userId).eq("threadId", threadId))
            .take(ERASE_BATCH)
    );
    if (!done) {
        yield* Effect.promise(() => ctx.scheduler.runAfter(0, internal.oriStreamLog.eraseThread, { threadId, userId }));
    }
});
