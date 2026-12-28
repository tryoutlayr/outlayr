import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export const SenderStatus = Schema.Literals(["waiting", "allowed", "blocked"]);

// Only senders outside the known banks, and only once their email passed the sender check.
export default Table.make(() =>
    Schema.Struct({
        firstSeenAt: Schema.Number,
        sender: Schema.String,
        status: SenderStatus,
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId", "sender"])
    .index("by_userId_and_status", ["userId", "status"]);
