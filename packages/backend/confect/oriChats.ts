import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";

import type { Doc, Id } from "../convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../convex/_generated/server";
import { findLink, writerOf } from "./guestLinks";
import type { openRunArgs, saveRowsArgs } from "./oriChats.spec";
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

/** Newest first. A chat with nothing said in it yet is left out. */
export const chatsOf = (db: QueryCtx["db"], userId: string) =>
    db
        .query("oriChats")
        .withIndex("by_userId_and_lastActiveAt", (q) => q.eq("userId", userId).gt("lastActiveAt", 0))
        .order("desc");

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

export const loadRows = Effect.fn("OriChats.loadRows")(function* loadRows(
    db: QueryCtx["db"],
    args: { cursor: string | null; kind: Kind; threadId: string; userId: string }
) {
    const { cursor, kind, threadId, userId } = args;
    const chat = yield* findChat(db, userId, threadId);
    if (chat === null) {
        return { bodies: [], chatId: null, cursor: null, revision: 0 };
    }
    const { length, revision } = chat[kind];
    const { continueCursor, isDone, page } = yield* Effect.promise(() =>
        rowsFrom(db, chat._id, kind, 0).paginate({ ...PAGE, cursor })
    );
    return {
        bodies: page.flatMap(({ body, position }) => (position < length ? [body] : [])),
        chatId: chat._id,
        cursor: isDone ? null : continueCursor,
        revision,
    };
});

type Writer = NonNullable<Effect.Success<ReturnType<typeof writerOf>>>;

const chatToOpen = Effect.fn("OriChats.chatToOpen")(function* chatToOpen(
    { db }: MutationCtx,
    { chatId, threadId, userId }: Schema.Struct.Type<typeof openRunArgs>,
    writer: Writer
) {
    if (chatId !== null) {
        const seen = yield* Effect.promise(() => db.get(chatId));
        return seen?.userId === userId || seen?.userId === writer.userId ? seen : null;
    }
    const existing = yield* findChat(db, userId, threadId);
    if (existing !== null) {
        return existing;
    }
    if (writer.kind === "signedIn") {
        const moved = yield* findChat(db, writer.userId, threadId);
        if (moved !== null) {
            return moved.fromGuest === writer.guestId ? moved : null;
        }
    }
    const empty = { length: 0, revision: 0 };
    const opened = yield* Effect.promise(() =>
        db.insert("oriChats", {
            activity: empty,
            lastActiveAt: 0,
            message: empty,
            saved: 0,
            threadId,
            userId: writer.userId,
            waiting: 0,
            ...(writer.kind === "signedIn" && { fromGuest: writer.guestId }),
        })
    );
    return yield* Effect.promise(() => db.get(opened));
});

/** A run opens with every message a person sends, so this is where a chat learns who last wrote in it, and when. */
const noteMessage = (db: MutationCtx["db"], { _id, fromGuest }: Doc<"oriChats">, { kind }: Writer, now: number) =>
    Effect.promise(async () => {
        if (kind === "guest") {
            await db.patch(_id, { guestActiveAt: now });
        } else if (kind === "account" && fromGuest !== undefined) {
            await db.patch(_id, { fromGuest: undefined });
        }
    });

/** Opens a run, or picks up the one with that id. Without a `chatId` the run has nowhere to write. */
export const openRun = Effect.fn("OriChats.openRun")(function* openRun(
    ctx: MutationCtx,
    args: Schema.Struct.Type<typeof openRunArgs>
) {
    const { db } = ctx;
    const { record, runId, startedAt, status, threadId, userId } = args;
    const now = yield* Clock.currentTimeMillis;
    const existing = yield* findRunOf(db, userId, runId);
    const writer = yield* writerOf(ctx, userId);
    // Only here does a chat begin, so an erased account can't get one back.
    if (writer === null) {
        return { chatId: null, record: existing?.record ?? record };
    }
    if (existing !== null) {
        yield* Effect.promise(() => db.patch(existing._id, { runningSince: now }));
        const chat = yield* Effect.promise(() => db.get(existing.chatId));
        // The run of a deleted chat stays with that chat, or trying it again would bring the chat back.
        if (chat?.threadId !== threadId) {
            return { chatId: null, record: existing.record };
        }
        yield* noteMessage(db, chat, writer, now);
        return { chatId: chat._id, record: existing.record };
    }
    const chat = yield* chatToOpen(ctx, args, writer);
    if (chat === null) {
        return { chatId: null, record };
    }
    yield* noteMessage(db, chat, writer, now);
    yield* Effect.promise(() =>
        db.insert("oriChatRuns", {
            chatId: chat._id,
            record,
            runId,
            runningSince: now,
            startedAt,
            status,
            userId: chat.userId,
        })
    );
    return { chatId: chat._id, record };
});

const patchRecord = (record: string, patch: string) => JSON.stringify({ ...JSON.parse(record), ...JSON.parse(patch) });

export const updateRun = Effect.fn("OriChats.updateRun")(function* updateRun(
    db: MutationCtx["db"],
    run: Doc<"oriChatRuns">,
    { patch, status = run.status }: { patch: string; status?: Doc<"oriChatRuns">["status"] | undefined }
) {
    const record = patchRecord(run.record, patch);
    const now = yield* Clock.currentTimeMillis;
    const begins = status === "running" && run.status !== "running";
    yield* Effect.promise(() => db.patch(run._id, { record, status, ...(begins && { runningSince: now }) }));
});

/** Replaces a chat's rows of one kind, writing only `changed`. */
export const saveRows = Effect.fn("OriChats.saveRows")(function* saveRows(
    ctx: MutationCtx,
    args: Schema.Struct.Type<typeof saveRowsArgs>
) {
    const { db } = ctx;
    const { about, asked, changed, chatId, kind, length, title, userId, withdrawn } = args;
    const chat = yield* Effect.promise(() => db.get(chatId));
    const writer = yield* writerOf(ctx, userId);
    if (chat === null || writer === null || (chat.userId !== userId && chat.userId !== writer.userId)) {
        return { status: "gone" as const };
    }
    const before = chat[kind];
    if (before.revision !== args.revision) {
        return { status: "stale" as const };
    }
    for (const { body, position } of changed) {
        const row = yield* Effect.promise(() =>
            db
                .query("oriChatRows")
                .withIndex("by_chatId_and_kind_and_position", (q) =>
                    q.eq("chatId", chatId).eq("kind", kind).eq("position", position)
                )
                .unique()
        );
        yield* Effect.promise(async () => {
            await (row === null
                ? db.insert("oriChatRows", { body, chatId, kind, position })
                : db.patch(row._id, { body }));
        });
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

const OUTCOME_RANK = { dropped: 0, saved: 1, undone: 2 } as const satisfies Record<Change["outcome"], number>;

/**
 * Reports repeat and arrive out of order, so an outcome only ever moves forward. Changes the chat never proposed are
 * left out, and make the answer "unknown".
 */
export const recordOutcomes = Effect.fn("OriChats.recordOutcomes")(function* recordOutcomes(
    db: MutationCtx["db"],
    args: { outcomes: readonly Change[]; threadId: string; userId: string }
) {
    const chat = yield* findChatOf(db, args.userId, args.threadId);
    if (chat === null) {
        return "gone" as const;
    }
    let { saved, waiting } = chat;
    let allKnown = true;
    for (const { changeId, outcome, rowIds } of args.outcomes) {
        const change = yield* findChange(db, chat._id, changeId);
        if (change === null) {
            allKnown = false;
            continue;
        }
        const before = change.outcome;
        if (before !== undefined && OUTCOME_RANK[outcome] < OUTCOME_RANK[before]) {
            continue;
        }
        yield* Effect.promise(() =>
            db.patch(change._id, { outcome, ...(rowIds !== undefined && { rowIds: [...rowIds] }) })
        );
        saved += Number(outcome === "saved") - Number(before === "saved");
        waiting -= Number(before === undefined);
    }
    if (saved !== chat.saved || waiting !== chat.waiting) {
        yield* Effect.promise(() => db.patch(chat._id, { saved, waiting }));
    }
    return allKnown ? ("recorded" as const) : ("unknown" as const);
});

export const findActiveRun = Effect.fn("OriChats.findActiveRun")(function* findActiveRun(
    db: QueryCtx["db"],
    userId: string,
    threadId: string
) {
    const chat = yield* findChat(db, userId, threadId);
    if (chat === null) {
        return null;
    }
    const now = yield* Clock.currentTimeMillis;
    const running = yield* Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_chatId_and_status_and_runningSince", (q) =>
                q
                    .eq("chatId", chat._id)
                    .eq("status", "running")
                    .gt("runningSince", now - RUN_LIFETIME_MS)
            )
            .order("desc")
            .take(20)
    );
    return running.toSorted((one, other) => other.startedAt - one.startedAt).at(0) ?? null;
});

/** Keeps that the person stopped a reply, so its message never reads as one that failed. False when they did not. */
export const noteStop = Effect.fn("OriChats.noteStop")(function* noteStop(
    db: MutationCtx["db"],
    { messageId, runId, userId }: { messageId: string; runId: string; userId: string }
) {
    const run = yield* findRunOf(db, userId, runId);
    if (run === null) {
        return false;
    }
    const logOf = (owner: string) =>
        Effect.promise(() =>
            db
                .query("oriStreamRuns")
                .withIndex("by_user_and_run", (q) => q.eq("userId", owner).eq("runId", runId))
                .first()
        );
    // A guest's log can reach the account after its chat.
    const log = (yield* logOf(userId)) ?? (yield* logOf(run.userId));
    if (log?.cancelled !== true) {
        return false;
    }
    yield* Effect.promise(() => db.patch(run._id, { stopped: messageId }));
    return true;
});

const STOPS = 500;

export const stopsIn = (db: QueryCtx["db"], chatId: Id<"oriChats">) =>
    Effect.promise(async () => {
        const runs = await db
            .query("oriChatRuns")
            .withIndex("by_chatId_and_status_and_runningSince", (q) => q.eq("chatId", chatId).eq("status", "aborted"))
            .order("desc")
            .take(STOPS);
        return runs.flatMap(({ stopped }) => (stopped === undefined ? [] : [stopped]));
    });

/** Deletes a page of one of a deleted chat's tables. Returns true once nothing of the chat is left. */
export const drainChatBatch = Effect.fn("OriChats.drainChatBatch")(function* drainChatBatch(
    db: MutationCtx["db"],
    chatId: Id<"oriChats">
) {
    const rows = () =>
        db.query("oriChatRows").withIndex("by_chatId_and_kind_and_position", (q) => q.eq("chatId", chatId));
    const changes = () => db.query("oriChatChanges").withIndex("by_chatId", (q) => q.eq("chatId", chatId));
    const runs = () =>
        db.query("oriChatRuns").withIndex("by_chatId_and_status_and_runningSince", (q) => q.eq("chatId", chatId));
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
