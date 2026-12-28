import type { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionArgs } from "convex/server";
import { and, asc, eq, lte, notInArray } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { oriOutcomes } from "@/db/schema";
import { transaction } from "@/db/transaction";

/** Whose chat it is, too: a phone can change hands before a report is sent. */
export interface OriChat {
    threadId: string;
    /** The `billingId` of the session, which is who the server files the chat under. */
    userId: string;
}

type Report = FunctionArgs<typeof api.oriChats.reportOutcomes>["outcomes"][number];

/** What became of one change. `rowIds` are the ledger rows it made or edited, the main one first. */
export type OriOutcome = Readonly<Report>;

export class OriOutcomesError extends Schema.TaggedError<OriOutcomesError>()("OriOutcomesError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "What became of Ori's changes could not be read or written";
    }
}

export const failed = (cause: unknown) => new OriOutcomesError({ cause });

const attempt = <A>(run: () => A) => Effect.try({ catch: failed, try: run });

/** The server's order (packages/backend/confect/oriChats.ts): an outcome only ever moves forward. */
const RANK = { dropped: 0, saved: 1, undone: 2 } as const satisfies Record<OriOutcome["outcome"], number>;

/** The server refuses a longer report, and a change with more rows. */
const REPORT_LIMIT = 200;
const ROWS_LIMIT = 700;

/**
 * A chat and its changes reach the server when the reply is stored, after the phone shows them, so one it does not
 * know yet may still come. No reply takes longer: Convex stops an action after 10 minutes.
 */
export const REPLY_LIMIT_MS = Duration.toMillis(Duration.minutes(15));

const ofChat = ({ threadId, userId }: OriChat) =>
    and(eq(oriOutcomes.userId, userId), eq(oriOutcomes.threadId, threadId));

/** Joins the caller's transaction, so an outcome is never kept without the write it tells about. */
export const recordOutcomes = Effect.fn("OriOutcomes.record")(function* recordOutcomes(
    db: Database,
    { threadId, userId }: OriChat,
    outcomes: readonly OriOutcome[]
) {
    const recordedAt = yield* DateTime.nowAsDate;
    yield* transaction(
        db,
        attempt(() => {
            for (const { changeId, outcome, rowIds } of outcomes) {
                const known = db
                    .select()
                    .from(oriOutcomes)
                    .where(and(ofChat({ threadId, userId }), eq(oriOutcomes.changeId, changeId)))
                    .get();
                if (known !== undefined && RANK[outcome] <= RANK[known.outcome]) {
                    continue;
                }
                const values = {
                    outcome,
                    recordedAt,
                    rowIds: (rowIds ?? known?.rowIds ?? []).slice(0, ROWS_LIMIT),
                    sent: false,
                };
                db.insert(oriOutcomes)
                    .values({ ...values, changeId, threadId, userId })
                    .onConflictDoUpdate({
                        set: values,
                        target: [oriOutcomes.userId, oriOutcomes.threadId, oriOutcomes.changeId],
                    })
                    .run();
            }
        }),
        failed
    );
});

/** Without rows it says nothing of them, or the server would erase its own. */
const toOutcome = ({ changeId, outcome, rowIds }: typeof oriOutcomes.$inferSelect): OriOutcome => ({
    changeId,
    outcome,
    ...(rowIds.length > 0 && { rowIds }),
});

const oldestFirst = [asc(oriOutcomes.recordedAt), asc(oriOutcomes.changeId)];

/** Oldest first. What the server took stays: until its answer is read again, only this row says the change is done. */
export const outcomesHere = (db: Database, chat: OriChat): OriOutcome[] =>
    db
        .select()
        .from(oriOutcomes)
        .where(ofChat(chat))
        .orderBy(...oldestFirst)
        .all()
        .map(toOutcome);

/** The changes saved here, undone or not, with their rows. */
export const settledHere = (db: Database, chat: OriChat) =>
    new Map(
        outcomesHere(db, chat).flatMap(({ changeId, outcome, rowIds }) =>
            outcome === "dropped" ? [] : [[changeId, [...(rowIds ?? [])]] as const]
        )
    );

/** As many as one report may carry. The rest go once these arrived. */
export const unsentOutcomes = (db: Database, chat: OriChat): OriOutcome[] =>
    db
        .select()
        .from(oriOutcomes)
        .where(and(ofChat(chat), eq(oriOutcomes.sent, false)))
        .orderBy(...oldestFirst)
        .limit(REPORT_LIMIT)
        .all()
        .map(toOutcome);

export const unsentThreads = (db: Database, userId: string) =>
    db
        .selectDistinct({ threadId: oriOutcomes.threadId })
        .from(oriOutcomes)
        .where(and(eq(oriOutcomes.userId, userId), eq(oriOutcomes.sent, false)))
        .all()
        .map(({ threadId }) => threadId);

/** Reads in its turn among the writes: they share one connection, which shows a save that can still fail. */
export const readCommitted = <A>(db: Database, read: () => A) => transaction(db, attempt(read), failed);

/** Marks what the server took. A change undone since it was sent still has its undo to send. */
export const outcomesArrived = Effect.fn("OriOutcomes.arrived")(function* outcomesArrived(
    db: Database,
    chat: OriChat,
    sent: readonly OriOutcome[]
) {
    yield* transaction(
        db,
        attempt(() => {
            for (const { changeId, outcome } of sent) {
                db.update(oriOutcomes)
                    .set({ sent: true })
                    .where(and(ofChat(chat), eq(oriOutcomes.changeId, changeId), eq(oriOutcomes.outcome, outcome)))
                    .run();
            }
        }),
        failed
    );
});

/**
 * The server does not know the chat or some of the changes: they were never stored, were deleted, or their reply is
 * still running. It does not say which changes, and repeating the ones it took is harmless. Says whether it gave up on
 * any, so the ones behind them get their turn.
 */
export const outcomesUnknown = Effect.fn("OriOutcomes.unknown")(function* outcomesUnknown(
    db: Database,
    chat: OriChat,
    sent: readonly OriOutcome[]
) {
    const now = yield* DateTime.nowAsDate;
    const settled = new Set(
        yield* attempt(() =>
            db
                .select({ changeId: oriOutcomes.changeId })
                .from(oriOutcomes)
                .where(and(ofChat(chat), lte(oriOutcomes.recordedAt, new Date(now.getTime() - REPLY_LIMIT_MS))))
                .all()
                .map(({ changeId }) => changeId)
        )
    );
    const given = sent.filter(({ changeId }) => settled.has(changeId));
    yield* outcomesArrived(db, chat, given);
    return given.length > 0;
});

/** Drops the outcomes of everyone but these people. */
export const forgetOutcomes = Effect.fn("OriOutcomes.forget")(function* forgetOutcomes(
    db: Database,
    keep: readonly string[] = []
) {
    yield* attempt(() =>
        db
            .delete(oriOutcomes)
            .where(notInArray(oriOutcomes.userId, [...keep]))
            .run()
    );
});

/** Drops the outcomes a person had by a moment, once the chats they belong to are gone. */
export const dropOutcomesUntil = Effect.fn("OriOutcomes.dropUntil")(function* dropOutcomesUntil(
    db: Database,
    userId: string,
    until: number
) {
    yield* attempt(() =>
        db
            .delete(oriOutcomes)
            .where(and(eq(oriOutcomes.userId, userId), lte(oriOutcomes.recordedAt, new Date(until))))
            .run()
    );
});

/**
 * Puts the outcomes of a guest under the account they signed in to, where the server moves their chats. Each one is
 * new again, so it outlasts a move that is still running there.
 */
export const bringOutcomes = Effect.fn("OriOutcomes.bring")(function* bringOutcomes(
    db: Database,
    guestId: string,
    userId: string
) {
    yield* transaction(
        db,
        Effect.gen(function* bring() {
            const rows = yield* attempt(() =>
                db
                    .select()
                    .from(oriOutcomes)
                    .where(eq(oriOutcomes.userId, guestId))
                    .orderBy(...oldestFirst)
                    .all()
            );
            for (const row of rows) {
                yield* recordOutcomes(db, { threadId: row.threadId, userId }, [toOutcome(row)]);
            }
            yield* attempt(() => db.delete(oriOutcomes).where(eq(oriOutcomes.userId, guestId)).run());
        }),
        failed
    );
});

/**
 * The server's outcomes, newest first, with the ones kept here over them. Of two for one change, the later step counts.
 */
export function layOver(server: readonly OriOutcome[], here: readonly OriOutcome[]): OriOutcome[] {
    const waiting = new Map(here.map((outcome) => [outcome.changeId, outcome]));
    const known = server.map((outcome) => {
        const pending = waiting.get(outcome.changeId);
        waiting.delete(outcome.changeId);
        return pending !== undefined && RANK[pending.outcome] > RANK[outcome.outcome]
            ? { ...outcome, ...pending }
            : outcome;
    });
    return [...[...waiting.values()].reverse(), ...known];
}
