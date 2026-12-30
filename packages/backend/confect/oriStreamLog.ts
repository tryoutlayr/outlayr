import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";

/** Bounded by bytes as well as by count: a chunk can be large. Convex allows one such read per transaction. */
export const CHUNK_PAGE = { cursor: null, maximumBytesRead: 4 * 1024 * 1024, numItems: 200 };
const ERASE_PAGE = { ...CHUNK_PAGE, numItems: 1000 };

/** Deletes one page of a run, and the run itself once it has no chunks left. */
export const purgePage = Effect.fn("OriStreamLog.purgePage")(function* purgePage(
    db: MutationCtx["db"],
    { _id }: Pick<Doc<"oriStreamRuns">, "_id">
) {
    const { isDone, page } = yield* Effect.promise(() =>
        db
            .query("oriStreamChunks")
            .withIndex("by_run_and_seq", (q) => q.eq("run", _id))
            .paginate(ERASE_PAGE)
    );
    yield* Effect.promise(() => Promise.all(page.map((chunk) => db.delete(chunk._id))));
    if (isDone) {
        yield* Effect.promise(() => db.delete(_id));
    }
    return { done: isDone, removed: page.length };
});

/**
 * For account deletion. One bounded batch: call again until it is `done` and removed nothing. Nobody reads or writes
 * these logs by then, because every function checks for a deletion that started.
 */
export const eraseOriStreams = Effect.fn("OriStreamLog.eraseOriStreams")(function* eraseOriStreams(
    { db }: MutationCtx,
    userId: string
) {
    const run = yield* Effect.promise(() =>
        db
            .query("oriStreamRuns")
            .withIndex("by_user_and_run", (q) => q.eq("userId", userId))
            .first()
    );
    if (run !== null) {
        const { removed } = yield* purgePage(db, run);
        return { done: false, removed };
    }
    const erasures = yield* Effect.promise(() =>
        db
            .query("oriStreamErasures")
            .withIndex("by_user_and_thread", (q) => q.eq("userId", userId))
            .collect()
    );
    yield* Effect.promise(() => Promise.all(erasures.map(({ _id }) => db.delete(_id))));
    return { done: true, removed: erasures.length };
});

/** For a deleted chat. One call is enough: its logs close with it and are deleted right after. */
export const eraseOriThreadStreams = Effect.fn("OriStreamLog.eraseOriThreadStreams")(function* eraseOriThreadStreams(
    { db, scheduler }: Pick<MutationCtx, "db" | "scheduler">,
    { chatId, threadId, userId }: { chatId: Id<"oriChats"> | undefined; threadId: string; userId: string }
): Effect.fn.Return<void> {
    const erasedAt = yield* Clock.currentTimeMillis;
    yield* Effect.promise(() => db.insert("oriStreamErasures", { erasedAt, threadId, userId }));
    if (chatId !== undefined) {
        yield* Effect.promise(() => scheduler.runAfter(0, internal.oriStreamLog.eraseChat, { chatId }));
    }
});
