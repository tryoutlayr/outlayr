import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { Doc } from "../convex/_generated/dataModel";
import type { Id } from "./_generated/id";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import accountDeletionJobsTable from "./_generated/tables/accountDeletionJobs";
import oriStreamChunksTable from "./_generated/tables/oriStreamChunks";
import oriStreamErasuresTable from "./_generated/tables/oriStreamErasures";
import oriStreamRunsTable from "./_generated/tables/oriStreamRuns";
import { deletionStarted, liveAuthUser } from "./lib/authUser";
import { refsTo } from "./lib/refsTo";
import { CHUNK_PAGE, purgePage } from "./oriStreamLog";
import spec from "./oriStreamLog.spec";

const refs = refsTo({ oriStreamLog: spec });

// Ten missed heartbeats, so a busy server is not taken for a dead one.
const LEASE_MS = 20_000;
/** Counted from the end of a reply or, when its process died, from its last sign of life. */
const KEEP_MS = Duration.toMillis(Duration.minutes(5));
/** Longer than a Convex action can run, so no request that began before the erase is still on its way. */
const ERASURE_TTL_MS = Duration.toMillis(Duration.minutes(40));
const SWEEP_BATCH = 200;

const encodeChunk = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

const signOfLife = (now: number) => ({ leaseUntil: now + LEASE_MS, purgeAt: now + KEEP_MS });

const runOf = Effect.fn("OriStreamLog.runOf")(function* runOf(userId: string, runId: string) {
    return Option.getOrNull(
        yield* (yield* DatabaseReader)
            .table(oriStreamRunsTable)
            .index("by_user_and_run", (q) => q.eq("userId", userId).eq("runId", runId))
            .first()
    );
});

const runById = Effect.fn("OriStreamLog.runById")(function* runById(run: Id<"oriStreamRuns">) {
    return yield* (yield* DatabaseReader)
        .table(oriStreamRunsTable)
        .get(run)
        .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
});

const isErased = Effect.fn("OriStreamLog.isErased")(function* isErased({
    startedAt,
    threadId,
    userId,
}: Pick<Doc<"oriStreamRuns">, "startedAt" | "threadId" | "userId">) {
    const reader = yield* DatabaseReader;
    const erasures = yield* reader
        .table(oriStreamErasuresTable)
        .index("by_user_and_erasedAt", (q) => q.eq("userId", userId).gte("erasedAt", startedAt))
        .collect();
    const deletions = yield* reader
        .table(accountDeletionJobsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .collect();
    return erasures.some((erasure) => erasure.threadId === threadId) || deletions.some(deletionStarted);
});

const isGone = Effect.fn("OriStreamLog.isGone")(function* isGone(row: Doc<"oriStreamRuns">) {
    return row.purgeAt <= (yield* Clock.currentTimeMillis) || (yield* isErased(row));
});

/** Null once the run ended or was erased. */
const writableRun = Effect.fn("OriStreamLog.writableRun")(function* writableRun(run: Id<"oriStreamRuns">) {
    const row = yield* runById(run);
    return row !== null && row.endedAt === null && !(yield* isGone(row)) ? row : null;
});

const isLive = Effect.fn("OriStreamLog.isLive")(function* isLive(userId: string) {
    const ctx = yield* MutationCtx;
    return (yield* Effect.promise(() => liveAuthUser(ctx, userId))) !== null;
});

const store = Effect.fn("OriStreamLog.store")(function* store(
    run: Id<"oriStreamRuns">,
    tail: number,
    chunks: readonly string[]
) {
    const table = (yield* DatabaseWriter).table(oriStreamChunksTable);
    for (const [index, chunk] of chunks.entries()) {
        yield* table.insert({ chunk, run, seq: tail + index + 1 });
    }
    return tail + chunks.length;
});

const storeBatch = Effect.fn("OriStreamLog.storeBatch")(function* storeBatch(
    row: Pick<Doc<"oriStreamRuns">, "_id" | "batch" | "cancelled" | "finished" | "tail">,
    { batch, chunks, finished }: { batch: number; chunks: readonly string[]; finished: boolean }
) {
    const { _id: run, cancelled } = row;
    // Its answer was lost on the way and the writer sent it again. Lower when the lost one lands after its repeat.
    if (batch <= row.batch) {
        return { cancelled, run, tail: row.tail };
    }
    const tail = yield* store(run, row.tail, chunks);
    yield* (yield* DatabaseWriter).table(oriStreamRunsTable).patch(run, {
        ...signOfLife(yield* Clock.currentTimeMillis),
        batch,
        finished: row.finished || finished,
        tail,
    });
    return { cancelled, run, tail };
});

const purgeIn = Effect.fn("OriStreamLog.purgeIn")(function* purgeIn(run: Id<"oriStreamRuns">, delay: number) {
    yield* (yield* Scheduler).runAfter(Duration.millis(delay), refs.internal.oriStreamLog.purge, { run });
});

const open = FunctionImpl.make(
    spec,
    "open",
    Effect.fn("OriStreamLog.open")(function* open({ runId, startedAt, threadId, userId, writer, ...batch }) {
        if ((yield* isErased({ startedAt, threadId, userId })) || !(yield* isLive(userId))) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        const existing = yield* runOf(userId, runId);
        if (existing?.writer === writer) {
            return (yield* writableRun(existing._id)) === null ? null : yield* storeBatch(existing, batch);
        }
        // One without a writer is a stop that arrived before its reply.
        if (existing !== null && (existing.writer !== null || existing.purgeAt <= now)) {
            return null;
        }
        const table = (yield* DatabaseWriter).table(oriStreamRunsTable);
        const empty = {
            ...signOfLife(now),
            batch: -1,
            cancelled: existing !== null,
            endedAt: null,
            finished: false,
            startedAt,
            tail: 0,
            threadId,
            writer,
        };
        let run = existing?._id;
        if (run === undefined) {
            run = yield* table.insert({ ...empty, runId, userId });
            yield* purgeIn(run, KEEP_MS);
        } else {
            yield* table.patch(run, empty);
        }
        return yield* storeBatch({ ...empty, _id: run }, batch);
    }, Effect.orDie)
);

const append = FunctionImpl.make(
    spec,
    "append",
    Effect.fn("OriStreamLog.append")(function* append({ run, ...batch }) {
        const row = yield* writableRun(run);
        if (row === null) {
            return null;
        }
        const { cancelled, tail } = yield* storeBatch(row, batch);
        return { cancelled, tail };
    }, Effect.orDie)
);

const renew = FunctionImpl.make(
    spec,
    "renew",
    Effect.fn("OriStreamLog.renew")(function* renew({ run }) {
        const row = yield* writableRun(run);
        if (row === null) {
            return null;
        }
        yield* (yield* DatabaseWriter).table(oriStreamRunsTable).patch(run, signOfLife(yield* Clock.currentTimeMillis));
        return { cancelled: row.cancelled };
    }, Effect.orDie)
);

const close = FunctionImpl.make(
    spec,
    "close",
    Effect.fn("OriStreamLog.close")(function* close({ run }) {
        if ((yield* writableRun(run)) !== null) {
            const now = yield* Clock.currentTimeMillis;
            yield* (yield* DatabaseWriter)
                .table(oriStreamRunsTable)
                .patch(run, { endedAt: now, purgeAt: now + KEEP_MS });
        }
        return null;
    }, Effect.orDie)
);

const cancel = FunctionImpl.make(
    spec,
    "cancel",
    Effect.fn("OriStreamLog.cancel")(function* cancel({ runId, userId }) {
        const table = (yield* DatabaseWriter).table(oriStreamRunsTable);
        const row = yield* runOf(userId, runId);
        if (row !== null) {
            if (row.endedAt === null && !row.cancelled) {
                yield* table.patch(row._id, { cancelled: true });
            }
            return null;
        }
        if (!(yield* isLive(userId))) {
            return null;
        }
        // The stop overtook its reply: leave it where the reply will find it when it opens.
        const now = yield* Clock.currentTimeMillis;
        const run = yield* table.insert({
            batch: -1,
            cancelled: true,
            endedAt: now,
            finished: false,
            leaseUntil: now,
            purgeAt: now + KEEP_MS,
            runId,
            startedAt: now,
            tail: 0,
            threadId: null,
            userId,
            writer: null,
        });
        yield* purgeIn(run, KEEP_MS);
        return null;
    }, Effect.orDie)
);

const endAbandoned = FunctionImpl.make(
    spec,
    "endAbandoned",
    Effect.fn("OriStreamLog.endAbandoned")(function* endAbandoned({ run }) {
        const row = yield* writableRun(run);
        const now = yield* Clock.currentTimeMillis;
        // Checked again inside the transaction, so a writer that was only slow keeps its run.
        if (row === null || row.leaseUntil > now) {
            return null;
        }
        const message = "The reply was interrupted";
        const tail = row.finished
            ? row.tail
            : yield* store(run, row.tail, [
                  encodeChunk({ code: "interrupted", error: { message }, message, timestamp: now, type: "RUN_ERROR" }),
              ]);
        // `purgeAt` stays where the last sign of life left it.
        yield* (yield* DatabaseWriter).table(oriStreamRunsTable).patch(run, { endedAt: now, tail });
        return null;
    }, Effect.orDie)
);

const eraseThread = FunctionImpl.make(
    spec,
    "eraseThread",
    Effect.fn("OriStreamLog.eraseThread")(function* eraseThread({ erasedAt, threadId, userId }) {
        const runs = yield* (yield* DatabaseReader)
            .table(oriStreamRunsTable)
            .index("by_user_and_thread", (q) => q.eq("userId", userId).eq("threadId", threadId))
            .collect();
        const table = (yield* DatabaseWriter).table(oriStreamRunsTable);
        for (const { _id, startedAt } of runs) {
            if (startedAt <= erasedAt) {
                yield* table.patch(_id, { purgeAt: 0 });
                yield* purgeIn(_id, 0);
            }
        }
        return null;
    }, Effect.orDie)
);

const purge = FunctionImpl.make(
    spec,
    "purge",
    Effect.fn("OriStreamLog.purge")(function* purge({ run }) {
        const row = yield* runById(run);
        if (row === null) {
            return null;
        }
        const left = row.purgeAt - (yield* Clock.currentTimeMillis);
        if (left > 0) {
            yield* purgeIn(run, left);
            return null;
        }
        const { done } = yield* purgePage((yield* MutationCtx).db, row);
        if (!done) {
            yield* purgeIn(run, 0);
        }
        return null;
    }, Effect.orDie)
);

/** Every run already has a job that purges it. This finds the ones whose job was late or failed. */
const sweep = FunctionImpl.make(
    spec,
    "sweep",
    Effect.fn("OriStreamLog.sweep")(function* sweep() {
        const reader = yield* DatabaseReader;
        const now = yield* Clock.currentTimeMillis;
        const overdue = yield* reader
            .table(oriStreamRunsTable)
            .index("by_purgeAt", (q) => q.lte("purgeAt", now))
            .take(SWEEP_BATCH);
        // One transaction each, so a run that cannot be erased does not hold up the rest.
        for (const { _id } of overdue) {
            yield* purgeIn(_id, 0);
        }
        const erasures = yield* reader
            .table(oriStreamErasuresTable)
            .index("by_erasedAt", (q) => q.lte("erasedAt", now - ERASURE_TTL_MS))
            .take(SWEEP_BATCH);
        const table = (yield* DatabaseWriter).table(oriStreamErasuresTable);
        for (const { _id } of erasures) {
            yield* table.delete(_id);
        }
        return null;
    }, Effect.orDie)
);

const read = FunctionImpl.make(
    spec,
    "read",
    Effect.fn("OriStreamLog.read")(function* read({ after, runId, userId }) {
        const row = yield* runOf(userId, runId);
        if (row === null || (yield* isGone(row))) {
            return null;
        }
        const { db } = yield* QueryCtx;
        const { isDone, page } = yield* Effect.promise(() =>
            db
                .query("oriStreamChunks")
                .withIndex("by_run_and_seq", (q) => q.eq("run", row._id).gt("seq", after))
                .paginate(CHUNK_PAGE)
        );
        return {
            chunks: page.map(({ chunk }) => chunk),
            ended: row.endedAt !== null,
            leaseUntil: row.leaseUntil,
            more: !isDone,
            run: row._id,
            tail: row.tail,
        };
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(open),
    Layer.provide(append),
    Layer.provide(renew),
    Layer.provide(close),
    Layer.provide(cancel),
    Layer.provide(endAbandoned),
    Layer.provide(eraseThread),
    Layer.provide(purge),
    Layer.provide(sweep),
    Layer.provide(read),
    GroupImpl.finalize
);
