import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export const RunStatus = Schema.Literals(["aborted", "completed", "failed", "interrupted", "running"]);

// Keyed by thread, not chat: the library opens a run before it saves the chat's first message.
export default Table.make(() =>
    Schema.Struct({
        /** The library's whole RunRecord as JSON text. */
        record: Schema.String,
        runId: Schema.String,
        status: RunStatus,
        threadId: Schema.String,
        userId: Schema.String,
    })
)
    .index("by_userId_and_runId", ["userId", "runId"])
    .index("by_userId_and_threadId_and_status", ["userId", "threadId", "status"]);
