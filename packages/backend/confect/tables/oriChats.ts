import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// `threadId` is made up by the phone, so it only names a chat together with its owner.
export default Table.make(() =>
    Schema.Struct({
        activityRevision: Schema.Number,
        lastActiveAt: Schema.Number,
        messageRevision: Schema.Number,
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
