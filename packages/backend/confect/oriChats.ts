import type { RunRecord } from "@tanstack/ai";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";

import type { Doc, Id } from "../convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../convex/_generated/server";
import { findLink, writerOf } from "./guestLinks";
import { settle } from "./lib/captureUsage";
import type { acceptArgs, saveRowsArgs } from "./oriChats.spec";
import { MAX_CHANGE_ROWS } from "./tables/oriChatChanges";
import type { ChangeOutcome } from "./tables/oriChatChanges";
import type { RowKind } from "./tables/oriChatRows";

type Kind = typeof RowKind.Type;
type Change = typeof ChangeOutcome.Type;

/** Bounded by bytes as well as by count. Convex allows one such read per transaction. */
const PAGE = { maximumBytesRead: 4 * 1024 * 1024, numItems: 500 };

/** Past Convex's 10 minute action limit nothing is still writing, so a run that never closed is not active. */
const RUN_LIFETIME_MS = Duration.toMillis(Duration.minutes(15));

export const findChat = (db: QueryCtx["db"], userId: string, threadId: string) =>
    Effect.promise(() =>
        db
            .query("oriChats")
            .withIndex("by_userId_and_threadId", (q) => q.eq("userId", userId).eq("threadId", threadId))
            .unique()
    );

/** Newest first, of one profile or of all. */
export const chatsOf = (db: QueryCtx["db"], userId: string, profileId?: string | null) =>
    (profileId === undefined
        ? db.query("oriChats").withIndex("by_userId_and_lastActiveAt", (q) => q.eq("userId", userId))
        : db
              .query("oriChats")
              .withIndex("by_userId_and_profileId_and_lastActiveAt", (q) =>
                  q.eq("userId", userId).eq("profileId", profileId)
              )
    ).order("desc");

export const findRun = (db: QueryCtx["db"], userId: string, runId: string) =>
    Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_userId_and_runId", (q) => q.eq("userId", userId).eq("runId", runId))
            .unique()
    );

/** The run a request opened, also once its guest signed in and the run moved to the account. */
export const findRunOf = Effect.fn("OriChats.findRunOf")(function* findRunOf(
    db: QueryCtx["db"],
    userId: string,
    runId: string
) {
    const run = yield* findRun(db, userId, runId);
    const link = run === null ? yield* findLink(db, userId) : null;
    return link === null ? run : yield* findRun(db, link.accountId, runId);
});

/** The chat a request is about, also once its guest signed in and the chat moved to the account. */
const findChatOf = Effect.fn("OriChats.findChatOf")(function* findChatOf(
    db: QueryCtx["db"],
    userId: string,
    threadId: string
) {
    const chat = yield* findChat(db, userId, threadId);
    const link = chat === null ? yield* findLink(db, userId) : null;
    if (link === null) {
        return chat;
    }
    const moved = yield* findChat(db, link.accountId, threadId);
    // The account can have a chat of its own by that id.
    return moved?.fromGuest === userId ? moved : null;
});

const findChange = (db: QueryCtx["db"], chatId: Id<"oriChats">, changeId: string) =>
    Effect.promise(() =>
        db
            .query("oriChatChanges")
            .withIndex("by_chatId_and_changeId", (q) => q.eq("chatId", chatId).eq("changeId", changeId))
            .unique()
    );

export const summaryOf = (chat: Doc<"oriChats">) => ({
    about: chat.about ?? null,
    lastActiveAt: chat.lastActiveAt,
    profileId: chat.profileId,
    saved: chat.saved,
    startedAt: chat._creationTime,
    threadId: chat.threadId,
    title: chat.title ?? null,
    waiting: chat.waiting,
});

/** One page of the changes that are no longer waiting, newest first. */
export const settledChanges = Effect.fn("OriChats.settledChanges")(function* settledChanges(
    db: QueryCtx["db"],
    chatId: Id<"oriChats">,
    cursor: string | null
) {
    const changes = yield* Effect.promise(() =>
        db
            .query("oriChatChanges")
            .withIndex("by_chatId", (q) => q.eq("chatId", chatId))
            .order("desc")
            .paginate({ ...PAGE, cursor })
    );
    return {
        cursor: changes.isDone ? null : changes.continueCursor,
        outcomes: changes.page.flatMap(({ changeId, outcome, rowIds }) =>
            outcome === undefined ? [] : [{ changeId, outcome, ...(rowIds !== undefined && { rowIds }) }]
        ),
    };
});

const rowsFrom = (db: QueryCtx["db"], chatId: Id<"oriChats">, kind: Kind, position: number) =>
    db
        .query("oriChatRows")
        .withIndex("by_chatId_and_kind_and_position", (q) =>
            q.eq("chatId", chatId).eq("kind", kind).gte("position", position)
        );

/** One place holds one row, also where a longer version of the chat left its own. */
const writeRow = Effect.fn("OriChats.writeRow")(function* writeRow(
    db: MutationCtx["db"],
    row: { body: string; chatId: Id<"oriChats">; kind: Kind; position: number }
) {
    const { body, chatId, kind, position } = row;
    yield* Effect.promise(async () => {
        const there = await db
            .query("oriChatRows")
            .withIndex("by_chatId_and_kind_and_position", (q) =>
                q.eq("chatId", chatId).eq("kind", kind).eq("position", position)
            )
            .unique();
        await (there === null ? db.insert("oriChatRows", row) : db.patch(there._id, { body }));
    });
});

export const loadRows = Effect.fn("OriChats.loadRows")(function* loadRows(
    db: QueryCtx["db"],
    args: { cursor: string | null; kind: Kind; threadId: string; userId: string }
) {
    const { cursor, kind, threadId, userId } = args;
    const chat = yield* findChatOf(db, userId, threadId);
    if (chat === null) {
        return { bodies: [], cursor: null, revision: 0 };
    }
    const { length, revision } = chat[kind];
    const { continueCursor, isDone, page } = yield* Effect.promise(() =>
        rowsFrom(db, chat._id, kind, 0).paginate({ ...PAGE, cursor })
    );
    return {
        bodies: page.flatMap(({ body, position }) => (position < length ? [body] : [])),
        cursor: isDone ? null : continueCursor,
        revision,
    };
});

type Writer = NonNullable<Effect.Success<ReturnType<typeof writerOf>>>;
type Run = Doc<"oriChatRuns">;

/** The library's RunRecord. `patch` is one too, as the library sends it. */
const recordWith = (record: string, more: Partial<RunRecord>, patch = "{}"): string =>
    JSON.stringify({ ...JSON.parse(record), ...JSON.parse(patch), ...more });

/** The chat a message goes in, or null when it may go in none. Only here does a chat begin. */
const chatToAcceptIn = Effect.fn("OriChats.chatToAcceptIn")(function* chatToAcceptIn(
    { db }: MutationCtx,
    { profileId, threadId, userId }: Pick<Schema.Struct.Type<typeof acceptArgs>, "profileId" | "threadId" | "userId">,
    writer: Writer
) {
    for (const owner of new Set([userId, writer.userId])) {
        const erased = yield* Effect.promise(() =>
            db
                .query("oriStreamErasures")
                .withIndex("by_user_and_thread", (q) => q.eq("userId", owner).eq("threadId", threadId))
                .first()
        );
        if (erased !== null) {
            return null;
        }
    }
    const existing = yield* findChatOf(db, userId, threadId);
    if (existing !== null) {
        return existing;
    }
    if (writer.kind === "signedIn" && (yield* findChat(db, writer.userId, threadId)) !== null) {
        return null;
    }
    const empty = { length: 0, revision: 0 };
    const opened = yield* Effect.promise(() =>
        db.insert("oriChats", {
            activity: empty,
            lastActiveAt: 0,
            message: empty,
            profileId,
            saved: 0,
            threadId,
            userId: writer.userId,
            waiting: 0,
            ...(writer.kind === "signedIn" && { fromGuest: writer.guestId }),
        })
    );
    return yield* Effect.promise(() => db.get(opened));
});

/** So a chat knows who last wrote in it, and when. */
const noteMessage = (db: MutationCtx["db"], { _id, fromGuest }: Doc<"oriChats">, { kind }: Writer, now: number) =>
    Effect.promise(async () => {
        if (kind === "guest") {
            await db.patch(_id, { guestActiveAt: now });
        } else if (kind === "account" && fromGuest !== undefined) {
            await db.patch(_id, { fromGuest: undefined });
        }
    });

const runningIn = Effect.fn("OriChats.runningIn")(function* runningIn(db: QueryCtx["db"], chatId: Id<"oriChats">) {
    const now = yield* Clock.currentTimeMillis;
    return yield* Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_chatId_and_status_and_startedAt", (q) =>
                q
                    .eq("chatId", chatId)
                    .eq("status", "running")
                    .gt("startedAt", now - RUN_LIFETIME_MS)
            )
            .order("desc")
            .first()
    );
});

const runsFor = (db: QueryCtx["db"], chatId: Id<"oriChats">, messageId: string) =>
    Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_chatId_and_messageId", (q) => q.eq("chatId", chatId).eq("messageId", messageId))
            .collect()
    );

/** Puts a message at the end of its chat. What the chat was goes to its run. */
const appendMessage = Effect.fn("OriChats.appendMessage")(function* appendMessage(
    db: MutationCtx["db"],
    { _id: chatId, asked, lastActiveAt, message, title }: Doc<"oriChats">,
    sent: Pick<Schema.Struct.Type<typeof acceptArgs>, "message" | "messageId" | "title">,
    now: number
) {
    yield* writeRow(db, { body: sent.message, chatId, kind: "message", position: message.length });
    yield* Effect.promise(() =>
        db.patch(chatId, {
            asked: sent.messageId,
            lastActiveAt: now,
            message: { length: message.length + 1, revision: message.revision + 1 },
            title: title ?? sent.title ?? undefined,
        })
    );
    return { asked, lastActiveAt, message, title };
});

/** Whether the person stopped a reply before the server heard of its message. */
const stoppedAhead = (db: QueryCtx["db"], userId: string, runId: string) =>
    Effect.promise(async () => {
        const log = await db
            .query("oriStreamRuns")
            .withIndex("by_user_and_run", (q) => q.eq("userId", userId).eq("runId", runId))
            .first();
        return log?.cancelled === true;
    });

/**
 * The first step of every message, before its capture or the model: all that follows hangs on the run it inserts. One
 * transaction, so of two phones that send at once one gets the turn, and a deleted chat never comes back.
 */
export const accept = Effect.fn("OriChats.accept")(function* accept(
    ctx: MutationCtx,
    sent: Schema.Struct.Type<typeof acceptArgs>
) {
    const { db } = ctx;
    const { messageId, profileId, runId, threadId, userId } = sent;
    const writer = yield* writerOf(ctx, userId);
    const chat = writer === null ? null : yield* chatToAcceptIn(ctx, sent, writer);
    if (writer === null || chat === null) {
        return { status: "gone" as const };
    }
    const repeated = yield* findRunOf(db, userId, runId);
    if (
        chat.profileId !== profileId ||
        (repeated !== null && (repeated.chatId !== chat._id || repeated.messageId !== messageId))
    ) {
        return { status: "invalid" as const };
    }
    const before = yield* runsFor(db, chat._id, messageId);
    if (before.some(({ status }) => status === "completed")) {
        return { status: "settled" as const };
    }
    if ((yield* runningIn(db, chat._id)) !== null) {
        return { status: "busy" as const };
    }
    // The library cuts a chat at the message it answers, so one that has others after it is past answering.
    if (repeated !== null || (before.length > 0 && chat.asked !== messageId)) {
        return { status: "settled" as const };
    }
    for (const { _id, stopped } of before) {
        if (stopped) {
            yield* Effect.promise(() => db.patch(_id, { stopped: undefined }));
        }
    }
    const startedAt = yield* Clock.currentTimeMillis;
    yield* noteMessage(db, chat, writer, startedAt);
    const record = recordWith("{}", { runId, startedAt, status: "running", threadId });
    const stopped = yield* stoppedAhead(db, userId, runId);
    // One sent again is in the chat since the first time.
    const prior = before.length === 0 ? yield* appendMessage(db, chat, sent, startedAt) : undefined;
    const run = yield* Effect.promise(() =>
        db.insert("oriChatRuns", {
            chatId: chat._id,
            messageId,
            prior,
            record,
            runId,
            startedAt,
            status: "running",
            userId: chat.userId,
            ...(stopped && { stopped }),
        })
    );
    return { chatId: chat._id, record, run, status: "accepted" as const };
});

const settleCapture = Effect.fn("OriChats.settleCapture")(function* settleCapture(
    ctx: MutationCtx,
    { _id, takeAttemptId }: Run,
    confirmed: boolean
) {
    const now = yield* Clock.currentTimeMillis;
    yield* Effect.promise(() => settle(ctx, takeAttemptId ?? _id, confirmed, now));
});

/** Closes a run that is still open. One that ends without an answer gives its capture back in the same step. */
export const endRun = Effect.fn("OriChats.endRun")(function* endRun(
    ctx: MutationCtx,
    run: Run,
    status: Exclude<Run["status"], "completed" | "running">
) {
    if (run.status !== "running") {
        return;
    }
    const finishedAt = yield* Clock.currentTimeMillis;
    yield* settleCapture(ctx, run, false);
    yield* Effect.promise(() =>
        ctx.db.patch(run._id, { record: recordWith(run.record, { finishedAt, status }), status })
    );
});

/** What the library says of its run. Only `saveRows` completes one, and one that ended stays as it ended. */
export const updateRun = Effect.fn("OriChats.updateRun")(function* updateRun(
    ctx: MutationCtx,
    run: Run,
    { patch, status }: { patch: string; status?: Run["status"] | undefined }
) {
    if (status !== undefined && status !== "completed" && status !== "running") {
        yield* endRun(ctx, run, status);
    }
    const now = yield* Effect.promise(() => ctx.db.get(run._id));
    if (now !== null) {
        const record = recordWith(now.record, { status: now.status }, patch);
        yield* Effect.promise(() => ctx.db.patch(run._id, { record }));
    }
});

/**
 * Takes back a message that was accepted and then refused, with the chat that began for it. A refusal can come late:
 * once the message was sent again, or anything was written after it, it stays, as one that got no answer.
 */
export const withdrawRun = Effect.fn("OriChats.withdrawRun")(function* withdrawRun(ctx: MutationCtx, run: Run) {
    const { db } = ctx;
    const { chatId, messageId, prior } = run;
    const chat = yield* Effect.promise(() => db.get(chatId));
    const isLast = chat !== null && prior !== undefined && chat.message.revision === prior.message.revision + 1;
    if (run.status !== "running" || !isLast || (yield* runsFor(db, chatId, messageId)).length > 1) {
        yield* endRun(ctx, run, "failed");
        return;
    }
    yield* settleCapture(ctx, run, false);
    yield* Effect.promise(() => db.delete(run._id));
    const row = yield* Effect.promise(() => rowsFrom(db, chatId, "message", prior.message.length).first());
    if (row !== null) {
        yield* Effect.promise(() => db.delete(row._id));
    }
    const { asked, lastActiveAt, message, title } = prior;
    yield* Effect.promise(() =>
        lastActiveAt === 0 ? db.delete(chatId) : db.patch(chatId, { asked, lastActiveAt, message, title })
    );
});

/** Whether the reply to an accepted message can still be written: its chat may be deleted since, or its run ended. */
export const isAnswering = Effect.fn("OriChats.isAnswering")(function* isAnswering(
    db: QueryCtx["db"],
    id: Id<"oriChatRuns">
) {
    const run = yield* Effect.promise(() => db.get(id));
    return run?.status === "running" && (yield* Effect.promise(() => db.get(run.chatId))) !== null;
});

/** A message is accepted a moment before the log of its reply opens. */
const LOG_GRACE_MS = 20_000;

/**
 * Whether the process writing a reply died and left its run open. The log has the last word: its writer renews it for
 * as long as it lives.
 */
const isDead = Effect.fn("OriChats.isDead")(function* isDead(
    db: QueryCtx["db"],
    { chatId, runId, startedAt, status }: Run
) {
    if (status !== "running") {
        return false;
    }
    const log = yield* Effect.promise(() =>
        db
            .query("oriStreamRuns")
            .withIndex("by_chat_and_run", (q) => q.eq("chatId", chatId).eq("runId", runId))
            .first()
    );
    const now = yield* Clock.currentTimeMillis;
    return log === null ? now - startedAt > LOG_GRACE_MS : log.endedAt !== null || log.leaseUntil < now;
});

export const deadRunIn = Effect.fn("OriChats.deadRunIn")(function* deadRunIn(
    db: QueryCtx["db"],
    userId: string,
    threadId: string
) {
    const chat = yield* findChatOf(db, userId, threadId);
    const run = chat === null ? null : yield* runningIn(db, chat._id);
    return run !== null && (yield* isDead(db, run)) ? run._id : null;
});

/** Declares a reply dead if its writer is gone. False when it may still be alive. */
export const buryRun = Effect.fn("OriChats.buryRun")(function* buryRun(ctx: MutationCtx, id: Id<"oriChatRuns">) {
    const run = yield* Effect.promise(() => ctx.db.get(id));
    if (run?.status !== "running") {
        return true;
    }
    if (!(yield* isDead(ctx.db, run))) {
        return false;
    }
    yield* endRun(ctx, run, "failed");
    return true;
});

/** Before a chat goes, or the reservation of a reply under way would outlive it. */
export const releaseRunning = Effect.fn("OriChats.releaseRunning")(function* releaseRunning(
    ctx: MutationCtx,
    chatId: Id<"oriChats">
) {
    const run = yield* runningIn(ctx.db, chatId);
    if (run !== null) {
        yield* settleCapture(ctx, run, false);
    }
});

/** A reply that already ended keeps its answer. */
export const stopRun = Effect.fn("OriChats.stopRun")(function* stopRun(
    db: MutationCtx["db"],
    userId: string,
    runId: string
) {
    const run = yield* findRunOf(db, userId, runId);
    if (run?.status === "running") {
        yield* Effect.promise(() => db.patch(run._id, { stopped: true }));
    }
});

const OUTCOME_RANK = { dropped: 0, saved: 1, undone: 2 } as const satisfies Record<Change["outcome"], number>;

/** Reports repeat and arrive out of order, so an outcome only ever moves forward. False when one was not known. */
const settleChanges = Effect.fn("OriChats.settleChanges")(function* settleChanges(
    db: MutationCtx["db"],
    chatId: Id<"oriChats">,
    outcomes: readonly Change[]
) {
    const chat = yield* Effect.promise(() => db.get(chatId));
    if (chat === null) {
        return false;
    }
    let { saved, waiting } = chat;
    let allKnown = true;
    for (const { changeId, outcome, rowIds } of outcomes) {
        const change = yield* findChange(db, chatId, changeId);
        if (change === null) {
            allKnown = false;
            continue;
        }
        const before = change.outcome;
        if (before !== undefined && OUTCOME_RANK[outcome] < OUTCOME_RANK[before]) {
            continue;
        }
        // Two phones with no signal can each save another option of the same change, and both stay in the ledger.
        const rows = [...new Set([...(change.rowIds ?? []), ...(rowIds ?? [])])].slice(0, MAX_CHANGE_ROWS);
        yield* Effect.promise(() => db.patch(change._id, { outcome, ...(rows.length > 0 && { rowIds: rows }) }));
        saved += Number(outcome === "saved") - Number(before === "saved");
        waiting -= Number(before === undefined);
    }
    if (saved !== chat.saved || waiting !== chat.waiting) {
        yield* Effect.promise(() => db.patch(chatId, { saved, waiting }));
    }
    return allKnown;
});

/** Replaces a chat's rows of one kind, writing only `changed`. */
export const saveRows = Effect.fn("OriChats.saveRows")(function* saveRows(
    ctx: MutationCtx,
    args: Schema.Struct.Type<typeof saveRowsArgs>
) {
    const { db } = ctx;
    const { about, answer, asked, changed, chatId, kind, length, title, userId, withdrawn } = args;
    const chat = yield* Effect.promise(() => db.get(chatId));
    const writer = yield* writerOf(ctx, userId);
    if (chat === null || writer === null || (chat.userId !== userId && chat.userId !== writer.userId)) {
        return { status: "gone" as const };
    }
    const run = yield* Effect.promise(() => db.get(args.run));
    // A reply declared dead or stopped has no answer any more, though its process may only have been slow.
    if (kind === "message" && (run?.status !== "running" || (run.stopped && answer !== null))) {
        return { status: "gone" as const };
    }
    const before = chat[kind];
    if (before.revision !== args.revision) {
        return { status: "stale" as const };
    }
    for (const { body, position } of changed) {
        yield* writeRow(db, { body, chatId, kind, position });
    }
    let { waiting } = chat;
    for (const changeId of new Set(changed.flatMap(({ changeIds }) => changeIds))) {
        if ((yield* findChange(db, chatId, changeId)) === null) {
            yield* Effect.promise(() => db.insert("oriChatChanges", { changeId, chatId }));
            waiting += 1;
        }
    }
    for (const changeId of withdrawn) {
        const change = yield* findChange(db, chatId, changeId);
        // One with an outcome stays: the same change can come back in a later answer.
        if (change !== null && change.outcome === undefined) {
            yield* Effect.promise(() => db.delete(change._id));
            waiting -= 1;
        }
    }
    const after = { length, revision: before.revision + 1 };
    const now = yield* Clock.currentTimeMillis;
    yield* Effect.promise(() =>
        db.patch(
            chatId,
            kind === "activity"
                ? { activity: after }
                : {
                      about: about ?? undefined,
                      asked: asked ?? undefined,
                      lastActiveAt: now,
                      message: after,
                      title: chat.title ?? title ?? undefined,
                      waiting,
                  }
        )
    );
    if (run !== null && answer !== null) {
        yield* settleCapture(ctx, run, answer.useful);
        const dropped = answer.dropped.map((changeId) => ({ changeId, outcome: "dropped" as const }));
        yield* settleChanges(db, chatId, dropped);
        const record = recordWith(run.record, { finishedAt: now, status: "completed" });
        yield* Effect.promise(() => db.patch(run._id, { record, status: "completed" }));
    }
    return { revision: after.revision, shorter: length < before.length, status: "saved" as const };
});

/** Deletes a page of what lies past a shortened list. Returns true once nothing does. */
export const trimRows = Effect.fn("OriChats.trimRows")(function* trimRows(
    db: MutationCtx["db"],
    { chatId, kind }: { chatId: Id<"oriChats">; kind: Kind }
) {
    const chat = yield* Effect.promise(() => db.get(chatId));
    if (chat === null) {
        return true;
    }
    const { isDone, page } = yield* Effect.promise(() =>
        rowsFrom(db, chatId, kind, chat[kind].length).paginate({ ...PAGE, cursor: null })
    );
    for (const row of page) {
        yield* Effect.promise(() => db.delete(row._id));
    }
    return isDone;
});

/** Changes the chat never proposed are left out, and make the answer "unknown". */
export const recordOutcomes = Effect.fn("OriChats.recordOutcomes")(function* recordOutcomes(
    db: MutationCtx["db"],
    args: { outcomes: readonly Change[]; threadId: string; userId: string }
) {
    const chat = yield* findChatOf(db, args.userId, args.threadId);
    if (chat === null) {
        return "gone" as const;
    }
    return (yield* settleChanges(db, chat._id, args.outcomes)) ? ("recorded" as const) : ("unknown" as const);
});

export const findActiveRun = Effect.fn("OriChats.findActiveRun")(function* findActiveRun(
    db: QueryCtx["db"],
    userId: string,
    threadId: string
) {
    const chat = yield* findChat(db, userId, threadId);
    return chat === null ? null : yield* runningIn(db, chat._id);
});

const STOPS = 500;

/** The reply being written in a chat, and those the person stopped. */
export const repliesIn = Effect.fn("OriChats.repliesIn")(function* repliesIn(
    db: QueryCtx["db"],
    userId: string,
    threadId: string
) {
    const chat = yield* findChatOf(db, userId, threadId);
    if (chat === null) {
        return { running: null, stopped: [] };
    }
    const running = yield* runningIn(db, chat._id);
    const runs = yield* Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_chatId_and_stopped", (q) => q.eq("chatId", chat._id).eq("stopped", true))
            .order("desc")
            .take(STOPS)
    );
    return {
        running: running && { messageId: running.messageId, runId: running.runId },
        stopped: runs.map(({ messageId }) => messageId),
    };
});

/** Deletes a page of one of a deleted chat's tables. Returns true once nothing of the chat is left. */
export const drainChatBatch = Effect.fn("OriChats.drainChatBatch")(function* drainChatBatch(
    db: MutationCtx["db"],
    chatId: Id<"oriChats">
) {
    const rows = () =>
        db.query("oriChatRows").withIndex("by_chatId_and_kind_and_position", (q) => q.eq("chatId", chatId));
    const changes = () => db.query("oriChatChanges").withIndex("by_chatId", (q) => q.eq("chatId", chatId));
    const runs = () => db.query("oriChatRuns").withIndex("by_chatId_and_messageId", (q) => q.eq("chatId", chatId));
    const page = { ...PAGE, cursor: null };
    const left = yield* Effect.promise(async () => {
        if ((await rows().first()) !== null) {
            return await rows().paginate(page);
        }
        if ((await changes().first()) !== null) {
            return await changes().paginate(page);
        }
        return await runs().paginate(page);
    });
    for (const row of left.page) {
        yield* Effect.promise(() => db.delete(row._id));
    }
    return left.page.length === 0;
});
