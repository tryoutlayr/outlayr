import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// A bucket takes no prefix so an account's total cannot come from it. One row per object, not a counter, because
// re-uploading a name replaces the object.
export default Table.make(() =>
    Schema.Struct({
        bytes: Schema.Number,
        /** Set once an erase let go of it. Past this moment the store is asked whether it is really gone. */
        goneBy: Schema.optional(Schema.Number),
        key: Schema.String,
        userId: Schema.String,
    })
)
    .index("by_user", ["userId"])
    .index("by_user_and_bytes", ["userId", "bytes"])
    .index("by_key", ["key"])
    .index("by_goneBy", ["goneBy"]);
