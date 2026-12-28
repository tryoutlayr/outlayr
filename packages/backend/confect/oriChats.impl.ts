import * as Cursor from "@confect/core/Cursor";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { MutationCtx as ConvexMutationCtx } from "../convex/_generated/server";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import { findLink } from "./guestLinks";
import { optionalBillingId, refuseOther, requireBillingId, requireUserId } from "./lib/auth";
import { authUserById } from "./lib/authUser";
import { dieAsConvexError } from "./lib/convexError";
import { refsTo } from "./lib/refsTo";
import {
    accept,
    buryRun,
    chatsOf,
    deadRunIn,
    drainChatBatch,
    endRun,
    findActiveRun,
    findChat,
    findRun,
    findRunOf,
    isAnswering,
    loadRows,
    recordOutcomes,
    releaseRunning,
    repliesIn,
    saveRows,
    settledChanges,
    summaryOf,
    trimRows,
    updateRun,
    withdrawRun,
} from "./oriChats";
import spec from "./oriChats.spec";
import { eraseOriThreadStreams } from "./oriStreamLog";
import type { CaptureAdmission } from "./receiptScan.spec";
import { beginTurn } from "./voiceEntry";

const refs = refsTo({ oriChats: spec });

/** Few, because erasing the stream log of each one takes up to 500 deletes of its own. */
const FORGET_BATCH = 10;

const RESUME_BATCH = 100;

/** The privacy policy promises a guest's chat is kept this long after its last message, and then goes. */
const GUEST_CHAT_IDLE_MS = Duration.toMillis(Duration.days(90));

const latest = FunctionImpl.make(
    spec,
    "latest",
    Effect.fn("OriChats.latest")(function* latest({ profileId }) {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalBillingId(ctx);
        if (userId === null) {
            return null;
        }
        const chat = yield* Effect.promise(() => chatsOf(ctx.db, userId, profileId).first());
        return chat === null ? null : summaryOf(chat);
    }, Effect.orDie)
);

const list = FunctionImpl.make(
    spec,
    "list",
    Effect.fn("OriChats.list")(function* list({ paginationOpts, profileId }) {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalBillingId(ctx);
        if (userId === null) {
            return { continueCursor: Cursor.Cursor.make(""), isDone: true, page: [] };
        }
        const { continueCursor, isDone, page } = yield* Effect.promise(() =>
            chatsOf(ctx.db, userId, profileId).paginate(paginationOpts)
        );
        return { continueCursor: Cursor.Cursor.make(continueCursor), isDone, page: page.map(summaryOf) };
    }, Effect.orDie)
);

const get = FunctionImpl.make(
    spec,
    "get",
    Effect.fn("OriChats.get")(function* get({ cursor = null, threadId }) {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalBillingId(ctx);
        const chat = userId === null ? null : yield* findChat(ctx.db, userId, threadId);
        if (chat === null) {
            return null;
        }
        return {
            ...summaryOf(chat),
            ...(yield* settledChanges(ctx.db, chat._id, cursor)),
            asked: chat.asked ?? null,
        };
    }, Effect.orDie)
);

// Without its row, a reply still being written and a run tried again have nothing left to save into.
const forgetThread = Effect.fn("OriChats.forgetThread")(function* forgetThread(
    ctx: ConvexMutationCtx,
    userId: string,
    threadId: string,
    chatId: Id<"oriChats"> | undefined
) {
    // Every way of deleting a chat passes here, so its replies' logs go too.
    yield* eraseOriThreadStreams(ctx, { chatId, threadId, userId });
    if (chatId !== undefined) {
        yield* releaseRunning(ctx, chatId);
        yield* Effect.promise(() => ctx.db.delete(chatId));
        const drainId = yield* Effect.promise(() => ctx.db.insert("oriChatDrains", { chatId }));
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.drainChat, { drainId });
    }
});

const remove = FunctionImpl.make(
    spec,
    "remove",
    Effect.fn("OriChats.remove")(function* remove({ threadId }) {
        const ctx = yield* MutationCtx;
        const userId = yield* requireBillingId(ctx);
        const chat = yield* findChat(ctx.db, userId, threadId);
        yield* forgetThread(ctx, userId, threadId, chat?._id);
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
    Effect.fn("OriChats.outcomes")(function* outcomes({ cursor, threadId, userId }) {
        const { db } = yield* QueryCtx;
        const chat = yield* findChat(db, userId, threadId);
        if (chat === null) {
            return { cursor: null, outcomes: [] };
        }
        const settled = yield* settledChanges(db, chat._id, cursor);
        return {
            cursor: settled.cursor,
            outcomes: settled.outcomes.map(({ changeId, outcome }) => ({ changeId, outcome })),
        };
    })
);

/** A little longer than a dead process keeps its lease, so the first look usually settles it. */
const BURY_AFTER = Duration.seconds(30);

const acceptMutation = FunctionImpl.make(
    spec,
    "accept",
    Effect.fn("OriChats.acceptMutation")(function* acceptMutation(sent) {
        const accepted = yield* accept(yield* MutationCtx, sent);
        if (accepted.status === "accepted") {
            const scheduler = yield* Scheduler;
            const { run } = accepted;
            yield* scheduler.runAfter(BURY_AFTER, refs.internal.oriChats.bury, { again: true, run });
        }
        return accepted;
    }, Effect.orDie)
);

const spendTake = FunctionImpl.make(
    spec,
    "spendTake",
    Effect.fn("OriChats.spendTake")(function* spendTake({ context, run, said, takeId, takeThreadId }) {
        const ctx = yield* MutationCtx;
        if (!(yield* isAnswering(ctx.db, run))) {
            return "gone" as const;
        }
        const turn = { context, inChat: true, mode: "final" as const, said, takeId, threadId: takeThreadId };
        const begun = yield* beginTurn(ctx, turn);
        if (begun === null) {
            return null;
        }
        if (begun.reserved !== undefined) {
            yield* Effect.promise(() => ctx.db.patch(run, { takeAttemptId: begun.reserved }));
        }
        return { adopts: begun.reuse ? begun.turnId : null };
    }, Effect.orDie)
);

const admit = FunctionImpl.make(
    spec,
    "admit",
    Effect.fn("OriChats.admit")(function* admit({ run }) {
        const ctx = yield* MutationCtx;
        if (!(yield* isAnswering(ctx.db, run))) {
            return "gone" as const;
        }
        // Under the run's own id and not one the phone picks, or many messages could share one capture.
        return yield* Effect.promise((): Promise<typeof CaptureAdmission.Type> =>
            ctx.runMutation(internal.voiceEntry.admit, { attemptId: run, captureId: run })
        );
    }, Effect.orDie)
);

const withdraw = FunctionImpl.make(
    spec,
    "withdraw",
    Effect.fn("OriChats.withdraw")(function* withdraw({ run: id }) {
        const ctx = yield* MutationCtx;
        const run = yield* Effect.promise(() => ctx.db.get(id));
        if (run !== null) {
            yield* withdrawRun(ctx, run);
        }
        return null;
    }, Effect.orDie)
);

const end = FunctionImpl.make(
    spec,
    "end",
    Effect.fn("OriChats.end")(function* end({ run: id }) {
        const ctx = yield* MutationCtx;
        const run = yield* Effect.promise(() => ctx.db.get(id));
        if (run !== null) {
            yield* endRun(ctx, run, "failed");
        }
        return null;
    }, Effect.orDie)
);

const deadRun = FunctionImpl.make(
    spec,
    "deadRun",
    Effect.fn("OriChats.deadRun")(function* deadRun({ threadId, userId }) {
        const { db } = yield* QueryCtx;
        return yield* deadRunIn(db, userId, threadId);
    }, Effect.orDie)
);

const bury = FunctionImpl.make(
    spec,
    "bury",
    Effect.fn("OriChats.bury")(function* bury({ again = false, run }) {
        if (!(yield* buryRun(yield* MutationCtx, run)) && again) {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(BURY_AFTER, refs.internal.oriChats.bury, { again, run });
        }
        return null;
    }, Effect.orDie)
);

const replies = FunctionImpl.make(
    spec,
    "replies",
    Effect.fn("OriChats.replies")(function* replies({ threadId, userId }) {
        const { db } = yield* QueryCtx;
        return yield* repliesIn(db, userId, threadId);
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
        const saved = yield* saveRows(yield* MutationCtx, args);
        if (saved.status !== "saved") {
            return saved;
        }
        if (saved.shorter) {
            const scheduler = yield* Scheduler;
            const { chatId, kind } = args;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.trimChat, { chatId, kind });
        }
        return { revision: saved.revision, status: saved.status };
    }, Effect.orDie)
);

const updateRunMutation = FunctionImpl.make(
    spec,
    "updateRun",
    Effect.fn("OriChats.updateRunMutation")(function* updateRunMutation({ patch, runId, status, userId }) {
        const ctx = yield* MutationCtx;
        const run = yield* findRunOf(ctx.db, userId, runId);
        if (run !== null) {
            yield* updateRun(ctx, run, { patch, status });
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

const trimChat = FunctionImpl.make(
    spec,
    "trimChat",
    Effect.fn("OriChats.trimChat")(function* trimChat(rows) {
        const { db } = yield* MutationCtx;
        if (!(yield* trimRows(db, rows))) {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.trimChat, rows);
        }
        return null;
    }, Effect.orDie)
);

const drainChat = FunctionImpl.make(
    spec,
    "drainChat",
    Effect.fn("OriChats.drainChat")(function* drainChat({ drainId }) {
        const { db } = yield* MutationCtx;
        const drain = yield* Effect.promise(() => db.get(drainId));
        if (drain === null) {
            return null;
        }
        if (yield* drainChatBatch(db, drain.chatId)) {
            yield* Effect.promise(() => db.delete(drainId));
        } else {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.drainChat, { drainId });
        }
        return null;
    }, Effect.orDie)
);

const resumeDrains = FunctionImpl.make(
    spec,
    "resumeDrains",
    Effect.fn("OriChats.resumeDrains")(function* resumeDrains() {
        const { db } = yield* MutationCtx;
        // Starting one that is still going is harmless: the two share what is left.
        const drains = yield* Effect.promise(() => db.query("oriChatDrains").take(RESUME_BATCH));
        const scheduler = yield* Scheduler;
        for (const { _id: drainId } of drains) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.drainChat, { drainId });
        }
        return null;
    }, Effect.orDie)
);

interface Whose {
    readonly before?: number | undefined;
    readonly fromGuest?: string | undefined;
    readonly userId: string;
}

/** Erases one batch and leaves the next to a job. Returns true once none is left. */
const forgetChats = Effect.fn("OriChats.forgetChats")(function* forgetChats(ctx: ConvexMutationCtx, whose: Whose) {
    const { before = Number.MAX_VALUE, fromGuest, userId } = whose;
    const chats = yield* Effect.promise(() =>
        (fromGuest === undefined
            ? ctx.db.query("oriChats").withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", before))
            : ctx.db
                  .query("oriChats")
                  .withIndex("by_userId_and_fromGuest", (q) =>
                      q.eq("userId", userId).eq("fromGuest", fromGuest).lt("_creationTime", before)
                  )
        ).take(FORGET_BATCH)
    );
    for (const chat of chats) {
        yield* forgetThread(ctx, userId, chat.threadId, chat._id);
    }
    if (chats.length < FORGET_BATCH) {
        return true;
    }
    const scheduler = yield* Scheduler;
    yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.forgetUser, whose);
    return false;
});

const forgetUser = FunctionImpl.make(
    spec,
    "forgetUser",
    Effect.fn("OriChats.forgetUser")(function* forgetUser(whose) {
        yield* forgetChats(yield* MutationCtx, whose);
        return null;
    }, Effect.orDie)
);

const serverTime = FunctionImpl.make(
    spec,
    "serverTime",
    Effect.fn("OriChats.serverTime")(function* serverTime() {
        yield* requireBillingId(yield* MutationCtx);
        return yield* Clock.currentTimeMillis;
    }, Effect.orDie)
);

const removeAll = FunctionImpl.make(
    spec,
    "removeAll",
    Effect.fn("OriChats.removeAll")(
        function* removeAll({ before, guestId, userId }) {
            const ctx = yield* MutationCtx;
            yield* refuseOther(yield* requireBillingId(ctx), userId);
            if (guestId === undefined) {
                return yield* forgetChats(ctx, { before, userId });
            }
            const link = yield* findLink(ctx.db, guestId);
            // Some may not have moved to the account yet. One that moves in between is found on the next call.
            const unmoved = link?.accountId !== userId || (yield* forgetChats(ctx, { before, userId: guestId }));
            const moved = yield* forgetChats(ctx, { before, fromGuest: guestId, userId });
            return unmoved && moved;
        },
        Effect.catchTags({ OtherAccount: dieAsConvexError }),
        Effect.orDie
    )
);

const removeGuestChats = FunctionImpl.make(
    spec,
    "removeGuestChats",
    Effect.fn("OriChats.removeGuestChats")(function* removeGuestChats({ guestId }) {
        const ctx = yield* MutationCtx;
        const userId = yield* requireUserId(ctx);
        const link = yield* findLink(ctx.db, guestId);
        if (link?.accountId === userId) {
            // Some may not have moved yet.
            yield* Effect.promise(() => ctx.db.patch(link._id, { unwanted: true }));
        }
        yield* forgetChats(ctx, { fromGuest: guestId, userId });
        return null;
    }, Effect.orDie)
);

const forgetIdleGuests = FunctionImpl.make(
    spec,
    "forgetIdleGuests",
    Effect.fn("OriChats.forgetIdleGuests")(function* forgetIdleGuests({ before, cursor }) {
        const ctx = yield* MutationCtx;
        const idleSince = before ?? (yield* Clock.currentTimeMillis) - GUEST_CHAT_IDLE_MS;
        const { continueCursor, isDone, page } = yield* Effect.promise(() =>
            ctx.db
                .query("oriChats")
                .withIndex("by_guestActiveAt", (q) => q.gt("guestActiveAt", 0).lte("guestActiveAt", idleSince))
                .paginate({ cursor, numItems: FORGET_BATCH })
        );
        for (const { _id, lastActiveAt, threadId, userId } of page) {
            // One whose guest just signed in is about to move, and a link says so before the chat does.
            const linked = (yield* findLink(ctx.db, userId)) !== null;
            const owner = yield* Effect.promise(() => authUserById(ctx, userId));
            // Ori's answer is stored minutes after the message that marked the chat, and counts as its last one.
            if (lastActiveAt <= idleSince && !linked && (owner === null || owner.isAnonymous === true)) {
                yield* forgetThread(ctx, userId, threadId, _id);
            }
        }
        if (!isDone) {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.forgetIdleGuests, {
                before: idleSince,
                cursor: continueCursor,
            });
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
    Layer.provide([acceptMutation, spendTake, admit, withdraw, end]),
    Layer.provide([deadRun, bury]),
    Layer.provide([recordOutcomesMutation, replies]),
    Layer.provide(loadRowsQuery),
    Layer.provide(saveRowsMutation),
    Layer.provide(updateRunMutation),
    Layer.provide(getRun),
    Layer.provide(activeRun),
    Layer.provide([trimChat, drainChat]),
    Layer.provide(resumeDrains),
    Layer.provide([forgetUser, serverTime, removeAll]),
    Layer.provide(removeGuestChats),
    Layer.provide(forgetIdleGuests),
    GroupImpl.finalize
);
