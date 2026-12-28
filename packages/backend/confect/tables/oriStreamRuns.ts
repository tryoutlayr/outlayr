import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/** One reply of Ori while it streams, and for a few minutes after, so a phone that lost it can catch up. */
export default Table.make(() =>
    Schema.Struct({
        /** The last batch stored, so one sent again because its answer was lost is not stored twice. */
        batch: Schema.Number,
        cancelled: Schema.Boolean,
        endedAt: Schema.NullOr(Schema.Number),
        /** Its last chunk was one the reply cannot go on after. */
        finished: Schema.Boolean,
        /** The writer renews this. Once it passes, the process that ran the reply is gone. */
        leaseUntil: Schema.Number,
        /** From here on nothing reads or writes the run, even while its chunks are still being deleted. */
        purgeAt: Schema.Number,
        /** The id the phone chose, unique per person only. */
        runId: Schema.String,
        /** When the request that writes it began. */
        startedAt: Schema.Number,
        /** How many chunks are stored; the last one's `seq`. */
        tail: Schema.Number,
        /** Null when a stop arrived before the reply it stops. */
        threadId: Schema.NullOr(Schema.String),
        userId: Schema.String,
        /** The request that writes it. Null when a stop arrived first. */
        writer: Schema.NullOr(Schema.String),
    })
)
    .index("by_purgeAt", ["purgeAt"])
    .index("by_user_and_run", ["userId", "runId"])
    .index("by_user_and_thread", ["userId", "threadId"]);
