import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// One row per upload link an assistant asked for. Only the token's hash is kept: the link itself is the credential.
export default Table.make(() =>
    Schema.Struct({
        connectionId: Schema.String,
        expiresAt: Schema.Number,
        hash: Schema.String,
        /** The photo it was spent on. The same photo may be sent again, so a lost answer can be retried. */
        imageKey: Schema.optional(Schema.String),
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_hash", ["hash"]);
