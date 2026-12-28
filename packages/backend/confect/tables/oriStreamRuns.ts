import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/** One reply of Ori while it streams, and for a few minutes after, so a phone that lost it can catch up. */
export default Table.make(() =>
    Schema.Struct({
        cancelled: Schema.Boolean,
        endedAt: Schema.NullOr(Schema.Number),
        /** The writer renews this. Once it passes, the process that ran the reply is gone. */
        leaseUntil: Schema.Number,
        /** The id the phone chose, unique per person only. */
        runId: Schema.String,
        /** How many chunks are stored; the last one's `seq`. */
        tail: Schema.Number,
        /** Null when a stop arrived before the reply it stops. */
        threadId: Schema.NullOr(Schema.String),
        userId: Schema.String,
    })
)
    .index("by_user_and_run", ["userId", "runId"])
    .index("by_user_and_thread", ["userId", "threadId"]);
