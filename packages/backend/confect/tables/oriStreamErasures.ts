import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/**
 * A deleted chat. While this row exists its logs are closed and none opens: the phone never reuses a deleted chat's id.
 * Kept apart from the runs: a reply being written changes its run so often that a slower change to it always loses.
 */
export default Table.make(() =>
    Schema.Struct({ erasedAt: Schema.Number, threadId: Schema.String, userId: Schema.String })
)
    .index("by_erasedAt", ["erasedAt"])
    .index("by_user_and_thread", ["userId", "threadId"]);
