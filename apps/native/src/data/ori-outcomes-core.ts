import type { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionArgs } from "convex/server";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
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
                const values = { outcome, recordedAt, rowIds: (rowIds ?? known?.rowIds ?? []).slice(0, ROWS_LIMIT) };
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

/** What the server has not taken yet, oldest first. Without rows it says nothing of them, or it would erase its own. */
export const allUnsent = (db: Database, chat: OriChat): OriOutcome[] =>
    db
        .select()
        .from(oriOutcomes)
        .where(ofChat(chat))
        .orderBy(asc(oriOutcomes.recordedAt), asc(oriOutcomes.changeId))
        .all()
        .map(({ changeId, outcome, rowIds }) => ({ changeId, outcome, ...(rowIds.length > 0 && { rowIds }) }));

/** The changes saved here, undone or not, with their rows. The ones the server took are not kept. */
export const settledHere = (db: Database, chat: OriChat) =>
    new Map(
        allUnsent(db, chat).flatMap(({ changeId, outcome, rowIds }) =>
            outcome === "dropped" ? [] : [[changeId, [...(rowIds ?? [])]] as const]
        )
    );

/** As many as one report may carry. The rest go once these arrived. */
export const unsentOutcomes = (db: Database, chat: OriChat): OriOutcome[] => allUnsent(db, chat).slice(0, REPORT_LIMIT);

export const unsentThreads = (db: Database, userId: string) =>
    db
        .selectDistinct({ threadId: oriOutcomes.threadId })
        .from(oriOutcomes)
        .where(eq(oriOutcomes.userId, userId))
        .all()
        .map(({ threadId }) => threadId);

/** Forgets what the server took. A change undone since it was sent stays, with its undo still to send. */
export const outcomesArrived = Effect.fn("OriOutcomes.arrived")(function* outcomesArrived(
    db: Database,
    chat: OriChat,
    sent: readonly OriOutcome[]
) {
    yield* transaction(
        db,
        attempt(() => {
            for (const { changeId, outcome } of sent) {
                db.delete(oriOutcomes)
                    .where(and(ofChat(chat), eq(oriOutcomes.changeId, changeId), eq(oriOutcomes.outcome, outcome)))
                    .run();
            }
        }),
        failed
    );
});

/**
 * The server does not know the chat or some of the changes: they were never stored, were deleted, or their reply is
 * still running. It does not say which changes, and repeating the ones it took is harmless.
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
                .where(and(ofChat(chat), sql`${oriOutcomes.recordedAt} <= ${now.getTime() - REPLY_LIMIT_MS}`))
                .all()
                .map(({ changeId }) => changeId)
        )
    );
    yield* outcomesArrived(
        db,
        chat,
        sent.filter(({ changeId }) => settled.has(changeId))
    );
});

/** Drops the reports of everyone but these people. */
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

/**
 * Puts the reports of a guest under the account they signed in to, where the server moves their chats. Each one is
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
            for (const threadId of yield* attempt(() => unsentThreads(db, guestId))) {
                const outcomes = yield* attempt(() => allUnsent(db, { threadId, userId: guestId }));
                yield* recordOutcomes(db, { threadId, userId }, outcomes);
            }
            yield* attempt(() => db.delete(oriOutcomes).where(eq(oriOutcomes.userId, guestId)).run());
        }),
        failed
    );
});

/**
 * The server's outcomes, newest first, with the unsent ones over them. Of two for one change, the later step counts.
 */
export function layOver(server: readonly OriOutcome[], unsent: readonly OriOutcome[]): OriOutcome[] {
    const waiting = new Map(unsent.map((outcome) => [outcome.changeId, outcome]));
    const known = server.map((outcome) => {
        const pending = waiting.get(outcome.changeId);
        waiting.delete(outcome.changeId);
        return pending !== undefined && RANK[pending.outcome] > RANK[outcome.outcome]
            ? { ...outcome, ...pending }
            : outcome;
    });
    return [...[...waiting.values()].reverse(), ...known];
}
