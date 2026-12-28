import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export const RunStatus = Schema.Literals(["aborted", "completed", "failed", "interrupted", "running"]);

// Tied to the chat's row, not its thread id, so deleting that row leaves every run of it with nothing to write into.
export default Table.make(() =>
    Schema.Struct({
        chatId: Id("oriChats"),
        /** The library's RunRecord as JSON text. */
        record: Schema.String,
        runId: Schema.String,
        /** When it last began, so a run picked up again is not taken for one that died long ago. */
        runningSince: Schema.Number,
        startedAt: Schema.Number,
        status: RunStatus,
        /** The message whose reply the person stopped. Missing when it ended any other way. */
        stopped: Schema.optional(Schema.String),
        userId: Schema.String,
    })
)
    .index("by_chatId_and_status_and_runningSince", ["chatId", "status", "runningSince"])
    .index("by_userId_and_runId", ["userId", "runId"]);
