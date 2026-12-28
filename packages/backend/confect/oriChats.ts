import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";

import type { Doc, Id } from "../convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../convex/_generated/server";
import type { saveRowsArgs } from "./oriChats.spec";
import type { ChangeOutcome } from "./tables/oriChatChanges";
import type { RowKind } from "./tables/oriChatRows";

type Kind = typeof RowKind.Type;
type Change = typeof ChangeOutcome.Type;

/** A row can reach Convex's 1 MiB, so pages are bounded by bytes as well as by count. */
const PAGE = { maximumBytesRead: 4 * 1024 * 1024, numItems: 500 };

export const DELETE_BATCH = 100;

/** Past Convex's 10 minute action limit nothing is still writing, so a run that never closed is not active. */
const RUN_LIFETIME_MS = Duration.toMillis(Duration.minutes(15));

const revisionField = { activity: "activityRevision", message: "messageRevision" } as const satisfies Record<
    Kind,
    keyof Doc<"oriChats">
>;

export const findChat = (db: QueryCtx["db"], userId: string, threadId: string) =>
    Effect.promise(() =>
        db
            .query("oriChats")
            .withIndex("by_userId_and_threadId", (q) => q.eq("userId", userId).eq("threadId", threadId))
            .unique()
    );

export const findRun = (db: QueryCtx["db"], userId: string, runId: string) =>
    Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_userId_and_runId", (q) => q.eq("userId", userId).eq("runId", runId))
            .unique()
    );

const changesOf = (db: QueryCtx["db"], chatId: Id<"oriChats">) =>
    db.query("oriChatChanges").withIndex("by_chatId_and_changeId", (q) => q.eq("chatId", chatId));

const findChange = (db: QueryCtx["db"], chatId: Id<"oriChats">, changeId: string) =>
    Effect.promise(() =>
        db
            .query("oriChatChanges")
            .withIndex("by_chatId_and_changeId", (q) => q.eq("chatId", chatId).eq("changeId", changeId))
            .unique()
    );

export const summaryOf = (chat: Doc<"oriChats">) => ({
    lastActiveAt: chat.lastActiveAt,
    saved: chat.saved,
    threadId: chat.threadId,
    title: chat.title ?? null,
    waiting: chat.waiting,
});

/** Every change of a chat that is no longer waiting. */
export const settledChanges = Effect.fn("OriChats.settledChanges")(function* settledChanges(
    db: QueryCtx["db"],
    chatId: Id<"oriChats">
) {
    const changes = yield* Effect.promise(() => changesOf(db, chatId).collect());
    return changes.flatMap(({ changeId, outcome, rowIds }) =>
        outcome === undefined ? [] : [{ changeId, outcome, ...(rowIds !== undefined && { rowIds }) }]
    );
});

export const withoutRowIds = (changes: readonly Change[]) =>
    changes.map(({ changeId, outcome }) => ({ changeId, outcome }));

export const loadRows = Effect.fn("OriChats.loadRows")(function* loadRows(
    db: QueryCtx["db"],
    args: { cursor: string | null; kind: Kind; threadId: string; userId: string }
) {
    const { cursor, kind, threadId, userId } = args;
    const chat = yield* findChat(db, userId, threadId);
    if (chat === null) {
        return { bodies: [], chatId: null, cursor: null, revision: 0, settled: [] };
    }
    const page = yield* Effect.promise(() =>
        db
            .query("oriChatRows")
            .withIndex("by_chatId_and_kind_and_position", (q) => q.eq("chatId", chat._id).eq("kind", kind))
            .paginate({ ...PAGE, cursor })
    );
    const settled = kind === "message" && cursor === null ? yield* settledChanges(db, chat._id) : [];
    return {
        bodies: page.page.map((row) => row.body),
        chatId: chat._id,
        cursor: page.isDone ? null : page.continueCursor,
        revision: chat[revisionField[kind]],
        settled: withoutRowIds(settled),
    };
});

type SaveRows = Schema.Struct.Type<typeof saveRowsArgs>;

const chatToWrite = Effect.fn("OriChats.chatToWrite")(function* chatToWrite(ctx: MutationCtx, args: SaveRows) {
    const { chatId, runId, threadId, userId } = args;
    if (chatId !== null) {
        const chat = yield* Effect.promise(() => ctx.db.get(chatId));
        return chat?.userId === userId ? chat : null;
    }
    const existing = yield* findChat(ctx.db, userId, threadId);
    if (existing !== null) {
        return existing;
    }
    // Deleting a chat takes its running runs along, so a reply that began just before cannot bring it back.
    if (args.kind === "activity" || runId === null || (yield* findRun(ctx.db, userId, runId)) === null) {
        return null;
    }
    const created = yield* Effect.promise(() =>
        ctx.db.insert("oriChats", {
            activityRevision: 0,
            lastActiveAt: 0,
            messageRevision: 0,
            saved: 0,
            threadId,
            userId,
            waiting: 0,
        })
    );
    return yield* Effect.promise(() => ctx.db.get(created));
});

/** Replaces a chat's rows of one kind, writing only `changed` and dropping what lies past `length`. */
export const saveRows = Effect.fn("OriChats.saveRows")(function* saveRows(ctx: MutationCtx, args: SaveRows) {
    const { db } = ctx;
    const { changed, kind, length, storedLength, title } = args;
    const chat = yield* chatToWrite(ctx, args);
    if (chat === null) {
        return { status: "gone" as const };
    }
    if (chat[revisionField[kind]] !== args.revision) {
        return { status: "stale" as const };
    }
    const from = (position: number) =>
        db
            .query("oriChatRows")
            .withIndex("by_chatId_and_kind_and_position", (q) =>
                q.eq("chatId", chat._id).eq("kind", kind).gte("position", position)
            );
    for (const { body, position } of changed) {
        const row = position < storedLength ? yield* Effect.promise(() => from(position).first()) : null;
        yield* Effect.promise(async () => {
            await (row === null
                ? db.insert("oriChatRows", { body, chatId: chat._id, kind, position })
                : db.patch(row._id, { body }));
        });
    }
    const extra = length < storedLength ? yield* Effect.promise(() => from(length).collect()) : [];
    for (const row of extra) {
        yield* Effect.promise(() => db.delete(row._id));
    }
    let { waiting } = chat;
    for (const changeId of new Set(changed.flatMap(({ changeIds }) => changeIds))) {
        if ((yield* findChange(db, chat._id, changeId)) === null) {
            yield* Effect.promise(() => db.insert("oriChatChanges", { changeId, chatId: chat._id }));
            waiting += 1;
        }
    }
    const revision = args.revision + 1;
    const now = yield* Clock.currentTimeMillis;
    yield* Effect.promise(() =>
        db.patch(
            chat._id,
            kind === "activity"
                ? { activityRevision: revision }
                : { lastActiveAt: now, messageRevision: revision, title: chat.title ?? title ?? undefined, waiting }
        )
    );
    return { chatId: chat._id, revision, status: "saved" as const };
});

const OUTCOME_RANK = { dropped: 0, saved: 1, undone: 2 } as const satisfies Record<Change["outcome"], number>;

/** Reports repeat and arrive out of order, so an outcome only ever moves forward. */
export const recordOutcomes = Effect.fn("OriChats.recordOutcomes")(function* recordOutcomes(
    db: MutationCtx["db"],
    args: { outcomes: readonly Change[]; threadId: string; userId: string }
) {
    const chat = yield* findChat(db, args.userId, args.threadId);
    if (chat === null) {
        return "gone" as const;
    }
    let { saved, waiting } = chat;
    for (const { changeId, outcome, rowIds } of args.outcomes) {
        const known = yield* findChange(db, chat._id, changeId);
        const before = known?.outcome;
        if (before !== undefined && OUTCOME_RANK[outcome] < OUTCOME_RANK[before]) {
            continue;
        }
        const settled = { outcome, ...(rowIds !== undefined && { rowIds: [...rowIds] }) };
        yield* Effect.promise(async () => {
            await (known === null
                ? db.insert("oriChatChanges", { ...settled, changeId, chatId: chat._id })
                : db.patch(known._id, settled));
        });
        saved += Number(outcome === "saved") - Number(before === "saved");
        waiting -= Number(known !== null && before === undefined);
    }
    if (saved !== chat.saved || waiting !== chat.waiting) {
        yield* Effect.promise(() => db.patch(chat._id, { saved, waiting }));
    }
    return "recorded" as const;
});

export const patchRecord = (record: string, patch: string) =>
    JSON.stringify({ ...JSON.parse(record), ...JSON.parse(patch) });

export const findActiveRun = Effect.fn("OriChats.findActiveRun")(function* findActiveRun(
    db: QueryCtx["db"],
    userId: string,
    threadId: string
) {
    const run = yield* Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_userId_and_threadId_and_status", (q) =>
                q.eq("userId", userId).eq("threadId", threadId).eq("status", "running")
            )
            .order("desc")
            .first()
    );
    const now = yield* Clock.currentTimeMillis;
    return run === null || now - run._creationTime > RUN_LIFETIME_MS ? null : run;
});

/** Returns true once nothing of the chat is left. */
export const drainChatBatch = Effect.fn("OriChats.drainChatBatch")(function* drainChatBatch(
    db: MutationCtx["db"],
    chat: { chatId: Id<"oriChats">; threadId: string; userId: string }
) {
    const rows = yield* Effect.promise(() =>
        db
            .query("oriChatRows")
            .withIndex("by_chatId_and_kind_and_position", (q) => q.eq("chatId", chat.chatId))
            .paginate({ ...PAGE, cursor: null })
    );
    const changes = yield* Effect.promise(() => changesOf(db, chat.chatId).take(DELETE_BATCH));
    const runs = yield* Effect.promise(() =>
        db
            .query("oriChatRuns")
            .withIndex("by_userId_and_threadId_and_status", (q) =>
                q.eq("userId", chat.userId).eq("threadId", chat.threadId)
            )
            .take(DELETE_BATCH)
    );
    for (const row of [...rows.page, ...changes, ...runs]) {
        yield* Effect.promise(() => db.delete(row._id));
    }
    return rows.isDone && changes.length < DELETE_BATCH && runs.length < DELETE_BATCH;
});
