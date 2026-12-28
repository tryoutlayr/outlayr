import * as Effect from "effect/Effect";

import type { MutationCtx } from "../convex/_generated/server";
import { findChat, findRun, stopRun } from "./oriChats";

/** Each row takes a few reads and one write, well inside one transaction. */
const MOVE_BATCH = 100;

interface Move {
    readonly accountId: string;
    readonly guestId: string;
}

/**
 * Gives the account one batch of the guest's chats. Returns true once none is left. Messages and outcomes hang from the
 * chat's row, so they follow it.
 */
export const moveChats = Effect.fn("OriGuestMove.moveChats")(function* moveChats(
    { db }: MutationCtx,
    { accountId, guestId }: Move
) {
    const chats = yield* Effect.promise(() =>
        db
            .query("oriChats")
            .withIndex("by_userId_and_threadId", (q) => q.eq("userId", guestId))
            .take(MOVE_BATCH)
    );
    for (const { _id, threadId } of chats) {
        const taken = (yield* findChat(db, accountId, threadId)) !== null;
        yield* Effect.promise(() =>
            db.patch(_id, {
                fromGuest: guestId,
                guestActiveAt: undefined,
                userId: accountId,
                // The account has a chat by that id. Its own row's id keeps the two apart.
                ...(taken && { threadId: _id }),
            })
        );
    }
    const runs = yield* Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_userId_and_runId", (q) => q.eq("userId", guestId))
            .take(MOVE_BATCH)
    );
    for (const { _id, runId } of runs) {
        const taken = (yield* findRun(db, accountId, runId)) !== null;
        yield* Effect.promise(() => (taken ? db.delete(_id) : db.patch(_id, { userId: accountId })));
    }
    const erasures = yield* Effect.promise(() =>
        db
            .query("oriStreamErasures")
            .withIndex("by_user_and_thread", (q) => q.eq("userId", guestId))
            .take(MOVE_BATCH)
    );
    for (const { _id, threadId } of erasures) {
        // It would close a chat the account has by that id.
        const open = (yield* findChat(db, accountId, threadId)) !== null;
        yield* Effect.promise(() => (open ? db.delete(_id) : db.patch(_id, { userId: accountId })));
    }
    return chats.length + runs.length + erasures.length === 0;
});

/**
 * Gives the account the logs of the guest's replies, so the phone can go on following one. Returns true once none is
 * left. Never in the transaction that moves the chats: a reply being written changes its log so often that this one
 * can lose to it until the reply ends.
 */
export const moveLogs = Effect.fn("OriGuestMove.moveLogs")(function* moveLogs(
    { db }: MutationCtx,
    { accountId, guestId }: Move
) {
    const logs = yield* Effect.promise(() =>
        db
            .query("oriStreamRuns")
            .withIndex("by_user_and_run", (q) => q.eq("userId", guestId))
            .take(MOVE_BATCH)
    );
    for (const { _id, cancelled, runId } of logs) {
        const known = yield* Effect.promise(() =>
            db
                .query("oriStreamRuns")
                .withIndex("by_user_and_run", (q) => q.eq("userId", accountId).eq("runId", runId))
                .first()
        );
        // A stop the phone sent as the account, before the reply it stops was the account's.
        const stop = known?.writer === null ? known : null;
        if (stop !== null) {
            yield* Effect.promise(() => db.delete(stop._id));
            yield* stopRun(db, accountId, runId);
        }
        yield* Effect.promise(() => db.patch(_id, { cancelled: cancelled || stop !== null, userId: accountId }));
    }
    return logs.length === 0;
});
