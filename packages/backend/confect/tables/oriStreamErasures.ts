import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/**
 * A deleted chat. While this row exists no message is accepted for it, so one another phone sent before it heard of the
 * delete cannot bring the chat back.
 */
export default Table.make(() =>
    Schema.Struct({ erasedAt: Schema.Number, threadId: Schema.String, userId: Schema.String })
)
    .index("by_erasedAt", ["erasedAt"])
    .index("by_user_and_thread", ["userId", "threadId"]);
