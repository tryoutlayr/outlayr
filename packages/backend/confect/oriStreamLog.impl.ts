import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { Id } from "./_generated/id";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, Scheduler } from "./_generated/services";
import oriStreamChunksTable from "./_generated/tables/oriStreamChunks";
import oriStreamRunsTable from "./_generated/tables/oriStreamRuns";
import { isDeleting } from "./lib/authUser";
import { refsTo } from "./lib/refsTo";
import { eraseOriThreadStreams, eraseRuns } from "./oriStreamLog";
import spec, { READ_BATCH } from "./oriStreamLog.spec";

const refs = refsTo({ oriStreamLog: spec });

// Ten missed heartbeats, so a busy server is not taken for a dead one.
const LEASE_MS = 20_000;
const KEEP_AFTER_END = Duration.minutes(5);

const LastChunk = Schema.fromJsonString(
    Schema.Struct({
        finishReason: Schema.optional(Schema.Unknown),
        metadata: Schema.optional(
            Schema.Struct({
                tanstack: Schema.optional(Schema.Struct({ finishReason: Schema.optional(Schema.Unknown) })),
            })
        ),
        type: Schema.String,
    })
);
const decodeLastChunk = Schema.decodeUnknownOption(LastChunk);
const encodeChunk = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

// An agent loop finishes once per model turn; only a finish that asked for no tool ends the reply.
const endsReply = (chunk: string) =>
    Option.match(decodeLastChunk(chunk), {
        onNone: () => false,
        onSome: ({ finishReason, metadata, type }) =>
            type === "RUN_ERROR" ||
            (type === "RUN_FINISHED" && (finishReason ?? metadata?.tanstack?.finishReason) !== "tool_calls"),
    });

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

const expireIn = Effect.fn("OriStreamLog.expireIn")(function* expireIn(
    run: Id<"oriStreamRuns">,
    delay: Duration.Duration
) {
    yield* (yield* Scheduler).runAfter(delay, refs.internal.oriStreamLog.expire, { run });
});

const open = FunctionImpl.make(
    spec,
    "open",
    Effect.fn("OriStreamLog.open")(function* open({ chunks, runId, threadId, userId }) {
        const ctx = yield* MutationCtx;
        if (yield* Effect.promise(() => isDeleting(ctx, userId))) {
            return null;
        }
        const existing = yield* runOf(userId, runId);
        if (existing !== null && existing.tail > 0) {
            return null;
        }
        const table = (yield* DatabaseWriter).table(oriStreamRunsTable);
        const live = {
            endedAt: null,
            leaseUntil: (yield* Clock.currentTimeMillis) + LEASE_MS,
            tail: chunks.length,
            threadId,
        };
        // A run with nothing stored is a stop that arrived before its reply.
        const cancelled = existing !== null;
        let run = existing?._id;
        if (run === undefined) {
            run = yield* table.insert({ ...live, cancelled, runId, userId });
            yield* expireIn(run, KEEP_AFTER_END);
        } else {
            yield* table.patch(run, live);
        }
        yield* store(run, 0, chunks);
        return { cancelled, run };
    }, Effect.orDie)
);

const append = FunctionImpl.make(
    spec,
    "append",
    Effect.fn("OriStreamLog.append")(function* append({ chunks, run }) {
        const row = yield* runById(run);
        if (row === null || row.endedAt !== null) {
            return null;
        }
        const tail = yield* store(run, row.tail, chunks);
        yield* (yield* DatabaseWriter)
            .table(oriStreamRunsTable)
            .patch(run, { leaseUntil: (yield* Clock.currentTimeMillis) + LEASE_MS, tail });
        return { cancelled: row.cancelled, tail };
    }, Effect.orDie)
);

const close = FunctionImpl.make(
    spec,
    "close",
    Effect.fn("OriStreamLog.close")(function* close({ run }) {
        const row = yield* runById(run);
        if (row !== null && row.endedAt === null) {
            yield* (yield* DatabaseWriter)
                .table(oriStreamRunsTable)
                .patch(run, { endedAt: yield* Clock.currentTimeMillis });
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
        const ctx = yield* MutationCtx;
        if (yield* Effect.promise(() => isDeleting(ctx, userId))) {
            return null;
        }
        // The stop overtook its reply: leave it where the reply will find it when it opens.
        const now = yield* Clock.currentTimeMillis;
        const run = yield* table.insert({
            cancelled: true,
            endedAt: now,
            leaseUntil: now,
            runId,
            tail: 0,
            threadId: null,
            userId,
        });
        yield* expireIn(run, KEEP_AFTER_END);
        return null;
    }, Effect.orDie)
);

// Checked again inside the transaction, so a writer that was only slow keeps its run.
const endIfAbandoned = Effect.fn("OriStreamLog.endIfAbandoned")(function* endIfAbandoned(run: Id<"oriStreamRuns">) {
    const row = yield* runById(run);
    const now = yield* Clock.currentTimeMillis;
    if (row === null || row.endedAt !== null || row.leaseUntil > now) {
        return row;
    }
    const last = yield* (yield* DatabaseReader)
        .table(oriStreamChunksTable)
        .index("by_run_and_seq", (q) => q.eq("run", run), "desc")
        .first();
    const finished = Option.isSome(last) && endsReply(last.value.chunk);
    const message = "The reply was interrupted";
    const tail = finished
        ? row.tail
        : yield* store(run, row.tail, [
              encodeChunk({ code: "interrupted", error: { message }, message, timestamp: now, type: "RUN_ERROR" }),
          ]);
    yield* (yield* DatabaseWriter).table(oriStreamRunsTable).patch(run, { endedAt: now, tail });
    return { ...row, endedAt: now, tail };
});

const endAbandoned = FunctionImpl.make(
    spec,
    "endAbandoned",
    Effect.fn("OriStreamLog.endAbandoned")(function* endAbandoned({ run }) {
        yield* endIfAbandoned(run);
        return null;
    }, Effect.orDie)
);

const expire = FunctionImpl.make(
    spec,
    "expire",
    Effect.fn("OriStreamLog.expire")(function* expire({ run }) {
        const row = yield* endIfAbandoned(run);
        if (row === null) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        const left = (row.endedAt ?? now) + Duration.toMillis(KEEP_AFTER_END) - now;
        if (left > 0) {
            yield* expireIn(run, Duration.millis(left));
            return null;
        }
        const { done } = yield* eraseRuns(yield* MutationCtx, [row]);
        if (!done) {
            yield* expireIn(run, Duration.zero);
        }
        return null;
    }, Effect.orDie)
);

const eraseThread = FunctionImpl.make(
    spec,
    "eraseThread",
    Effect.fn("OriStreamLog.eraseThread")(function* eraseThread(chat) {
        yield* eraseOriThreadStreams(yield* MutationCtx, chat);
        return null;
    }, Effect.orDie)
);

const read = FunctionImpl.make(
    spec,
    "read",
    Effect.fn("OriStreamLog.read")(function* read({ after, runId, userId }) {
        const row = yield* runOf(userId, runId);
        if (row === null) {
            return null;
        }
        const chunks = yield* (yield* DatabaseReader)
            .table(oriStreamChunksTable)
            .index("by_run_and_seq", (q) => q.eq("run", row._id).gt("seq", after))
            .take(READ_BATCH);
        return {
            chunks: chunks.map(({ chunk }) => chunk),
            ended: row.endedAt !== null,
            leaseUntil: row.leaseUntil,
            run: row._id,
            tail: row.tail,
        };
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(open),
    Layer.provide(append),
    Layer.provide(close),
    Layer.provide(cancel),
    Layer.provide(endAbandoned),
    Layer.provide(expire),
    Layer.provide(eraseThread),
    Layer.provide(read),
    GroupImpl.finalize
);
