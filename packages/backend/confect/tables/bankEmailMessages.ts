import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export const MessageStatus = Schema.Literals([
    // Still holding the raw email.
    "queued",
    "waiting",
    // Read: an entry was filed, or the email described no movement.
    "filed",
    "noEntry",
    // Never read.
    "unverified",
    "blocked",
    "dropped",
    "expired",
    "overLimit",
    // Every attempt to read it failed.
    "failed",
]);

export default Table.make(() =>
    Schema.Struct({
        entryId: Schema.optional(Schema.String),
        key: Schema.String,
        receivedAt: Schema.Number,
        /** Null when the email named no single sender. For `unverified` it is only what the email claimed. */
        sender: Schema.NullOr(Schema.String),
        status: MessageStatus,
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId", "receivedAt"])
    .index("by_userId_and_key", ["userId", "key"])
    .index("by_userId_and_status", ["userId", "status", "sender"]);
