import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/**
 * Closes the logs of a deleted chat, even one whose request began before `erasedAt` and has not written yet. Kept apart
 * from the runs: a reply being written changes its run so often that a slower change to it always loses.
 */
export default Table.make(() =>
    Schema.Struct({ erasedAt: Schema.Number, threadId: Schema.String, userId: Schema.String })
)
    .index("by_erasedAt", ["erasedAt"])
    .index("by_user_and_erasedAt", ["userId", "erasedAt"]);
