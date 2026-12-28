import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/** `length` is how many rows count. Rows past it are leftovers of a longer version, about to be deleted. */
const Rows = Schema.Struct({ length: Schema.Number, revision: Schema.Number });

// `threadId` is made up by the phone, so it only names a chat together with its owner.
export default Table.make(() =>
    Schema.Struct({
        activity: Rows,
        /** 0 until its first message is stored. The library opens a run before that, and a run needs its chat. */
        lastActiveAt: Schema.Number,
        message: Rows,
        /** How many of its changes are saved and not undone. */
        saved: Schema.Number,
        threadId: Schema.String,
        title: Schema.optional(Schema.String),
        userId: Schema.String,
        /** How many of its changes have no outcome yet. */
        waiting: Schema.Number,
    })
)
    .index("by_userId_and_lastActiveAt", ["userId", "lastActiveAt"])
    .index("by_userId_and_threadId", ["userId", "threadId"]);
