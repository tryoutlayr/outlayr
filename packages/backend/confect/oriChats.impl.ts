import * as Cursor from "@confect/core/Cursor";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { Doc } from "../convex/_generated/dataModel";
import type { MutationCtx as ConvexMutationCtx } from "../convex/_generated/server";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import { optionalBillingId, requireBillingId } from "./lib/auth";
import { liveAuthUser } from "./lib/authUser";
import { refsTo } from "./lib/refsTo";
import {
    DELETE_BATCH,
    drainChatBatch,
    findActiveRun,
    findChat,
    findRun,
    loadRows,
    patchRecord,
    recordOutcomes,
    saveRows,
    settledChanges,
    summaryOf,
    withoutRowIds,
} from "./oriChats";
import spec from "./oriChats.spec";
import { eraseOriThreadStreams } from "./oriStreamLog";

const refs = refsTo({ oriChats: spec });

const latest = FunctionImpl.make(
    spec,
    "latest",
    Effect.fn("OriChats.latest")(function* latest() {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalBillingId(ctx);
        if (userId === null) {
            return null;
        }
        const chat = yield* Effect.promise(() =>
            ctx.db
                .query("oriChats")
                .withIndex("by_userId_and_lastActiveAt", (q) => q.eq("userId", userId))
                .order("desc")
                .first()
        );
        return chat === null ? null : summaryOf(chat);
    }, Effect.orDie)
);

const list = FunctionImpl.make(
    spec,
    "list",
    Effect.fn("OriChats.list")(function* list({ paginationOpts }) {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalBillingId(ctx);
        if (userId === null) {
            return { continueCursor: Cursor.Cursor.make(""), isDone: true, page: [] };
        }
        const { continueCursor, isDone, page } = yield* Effect.promise(() =>
            ctx.db
                .query("oriChats")
                .withIndex("by_userId_and_lastActiveAt", (q) => q.eq("userId", userId))
                .order("desc")
                .paginate(paginationOpts)
        );
        return { continueCursor: Cursor.Cursor.make(continueCursor), isDone, page: page.map(summaryOf) };
    }, Effect.orDie)
);

const get = FunctionImpl.make(
    spec,
    "get",
    Effect.fn("OriChats.get")(function* get({ threadId }) {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalBillingId(ctx);
        const chat = userId === null ? null : yield* findChat(ctx.db, userId, threadId);
        if (chat === null) {
            return null;
        }
        return { ...summaryOf(chat), outcomes: yield* settledChanges(ctx.db, chat._id) };
    }, Effect.orDie)
);

// In the caller's transaction, so a reply still being written has nothing left to save into.
const forgetThread = Effect.fn("OriChats.forgetThread")(function* forgetThread(
    ctx: ConvexMutationCtx,
    userId: string,
    threadId: string,
    chat: Doc<"oriChats"> | null
) {
    const running = yield* Effect.promise(() =>
        ctx.db
            .query("oriChatRuns")
            .withIndex("by_userId_and_threadId_and_status", (q) =>
                q.eq("userId", userId).eq("threadId", threadId).eq("status", "running")
            )
            .collect()
    );
    for (const run of running) {
        yield* Effect.promise(() => ctx.db.delete(run._id));
    }
    // Every way of deleting a chat passes here, so its replies' logs go too.
    yield* eraseOriThreadStreams(ctx, { threadId, userId });
    if (chat !== null) {
        yield* Effect.promise(() => ctx.db.delete(chat._id));
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.drainChat, {
            chatId: chat._id,
            threadId,
            userId,
        });
    }
});

const remove = FunctionImpl.make(
    spec,
    "remove",
    Effect.fn("OriChats.remove")(function* remove({ threadId }) {
        const ctx = yield* MutationCtx;
        const userId = yield* requireBillingId(ctx);
        yield* forgetThread(ctx, userId, threadId, yield* findChat(ctx.db, userId, threadId));
        return null;
    }, Effect.orDie)
);

const reportOutcomes = FunctionImpl.make(
    spec,
    "reportOutcomes",
    Effect.fn("OriChats.reportOutcomes")(function* reportOutcomes(report) {
        const ctx = yield* MutationCtx;
        return yield* recordOutcomes(ctx.db, { ...report, userId: yield* requireBillingId(ctx) });
    }, Effect.orDie)
);

const outcomes = FunctionImpl.make(
    spec,
    "outcomes",
    Effect.fn("OriChats.outcomes")(function* outcomes({ threadId, userId }) {
        const { db } = yield* QueryCtx;
        const chat = yield* findChat(db, userId, threadId);
        return chat === null ? [] : withoutRowIds(yield* settledChanges(db, chat._id));
    })
);

const recordOutcomesMutation = FunctionImpl.make(
    spec,
    "recordOutcomes",
    Effect.fn("OriChats.recordOutcomesMutation")(function* recordOutcomesMutation(report) {
        return yield* recordOutcomes((yield* MutationCtx).db, report);
    })
);

const loadRowsQuery = FunctionImpl.make(
    spec,
    "loadRows",
    Effect.fn("OriChats.loadRowsQuery")(function* loadRowsQuery(args) {
        return yield* loadRows((yield* QueryCtx).db, args);
    })
);

const saveRowsMutation = FunctionImpl.make(
    spec,
    "saveRows",
    Effect.fn("OriChats.saveRowsMutation")(function* saveRowsMutation(args) {
        return yield* saveRows(yield* MutationCtx, args);
    })
);

const openRun = FunctionImpl.make(
    spec,
    "openRun",
    Effect.fn("OriChats.openRun")(function* openRun(run) {
        const ctx = yield* MutationCtx;
        const existing = yield* findRun(ctx.db, run.userId, run.runId);
        if (existing !== null) {
            return existing.record;
        }
        // Like a new chat, a run opened after its account is gone would stay behind.
        if ((yield* Effect.promise(() => liveAuthUser(ctx, run.userId))) !== null) {
            yield* Effect.promise(() => ctx.db.insert("oriChatRuns", run));
        }
        return run.record;
    })
);

const updateRun = FunctionImpl.make(
    spec,
    "updateRun",
    Effect.fn("OriChats.updateRun")(function* updateRun({ patch, runId, status, userId }) {
        const { db } = yield* MutationCtx;
        const run = yield* findRun(db, userId, runId);
        if (run !== null) {
            const record = patchRecord(run.record, patch);
            yield* Effect.promise(() => db.patch(run._id, { record, status: status ?? run.status }));
        }
        return null;
    })
);

const getRun = FunctionImpl.make(
    spec,
    "getRun",
    Effect.fn("OriChats.getRun")(function* getRun({ runId, userId }) {
        const { db } = yield* QueryCtx;
        return (yield* findRun(db, userId, runId))?.record ?? null;
    })
);

const activeRun = FunctionImpl.make(
    spec,
    "activeRun",
    Effect.fn("OriChats.activeRun")(function* activeRun({ threadId, userId }) {
        const { db } = yield* QueryCtx;
        return (yield* findActiveRun(db, userId, threadId))?.record ?? null;
    })
);

const drainChat = FunctionImpl.make(
    spec,
    "drainChat",
    Effect.fn("OriChats.drainChat")(function* drainChat(chat) {
        const { db } = yield* MutationCtx;
        if (!(yield* drainChatBatch(db, chat))) {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.drainChat, chat);
        }
        return null;
    }, Effect.orDie)
);

const forgetUser = FunctionImpl.make(
    spec,
    "forgetUser",
    Effect.fn("OriChats.forgetUser")(function* forgetUser({ userId }) {
        const ctx = yield* MutationCtx;
        const { db } = ctx;
        const chats = yield* Effect.promise(() =>
            db
                .query("oriChats")
                .withIndex("by_userId_and_threadId", (q) => q.eq("userId", userId))
                .take(DELETE_BATCH)
        );
        for (const chat of chats) {
            yield* forgetThread(ctx, userId, chat.threadId, chat);
        }
        // A run whose first message was never saved belongs to no chat.
        const runs = yield* Effect.promise(() =>
            db
                .query("oriChatRuns")
                .withIndex("by_userId_and_runId", (q) => q.eq("userId", userId))
                .take(DELETE_BATCH)
        );
        for (const run of runs) {
            yield* Effect.promise(() => db.delete(run._id));
        }
        if (chats.length === DELETE_BATCH || runs.length === DELETE_BATCH) {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.forgetUser, { userId });
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(latest),
    Layer.provide(list),
    Layer.provide(get),
    Layer.provide(remove),
    Layer.provide(reportOutcomes),
    Layer.provide(outcomes),
    Layer.provide(recordOutcomesMutation),
    Layer.provide(loadRowsQuery),
    Layer.provide(saveRowsMutation),
    Layer.provide(openRun),
    Layer.provide(updateRun),
    Layer.provide(getRun),
    Layer.provide(activeRun),
    Layer.provide(drainChat),
    Layer.provide(forgetUser),
    GroupImpl.finalize
);
