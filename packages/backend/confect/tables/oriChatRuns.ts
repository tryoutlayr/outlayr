import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";
import { Rows } from "./oriChats";

export const RunStatus = Schema.Literals(["aborted", "completed", "failed", "interrupted", "running"]);

/**
 * One message the server accepted, and the reply to it: which chat it writes in, what it may cost, how it ended. Tied
 * to the chat's row, not its thread id, so deleting that row leaves every run of it with nothing to write into.
 */
export default Table.make(() =>
    Schema.Struct({
        chatId: Id("oriChats"),
        /** The person's message. One can be accepted again after its reply failed, and is answered once at most. */
        messageId: Schema.String,
        /** The chat as it was before this message went in, to put it back if the message is refused. */
        prior: Schema.optional(
            Schema.Struct({
                asked: Schema.optional(Schema.String),
                /** 0 when the chat began with this message. */
                lastActiveAt: Schema.Number,
                message: Rows,
                title: Schema.optional(Schema.String),
            })
        ),
        /** The library's RunRecord as JSON text. */
        record: Schema.String,
        runId: Schema.String,
        startedAt: Schema.Number,
        status: RunStatus,
        /** The person ended it on purpose, so its message never reads as one that failed. */
        stopped: Schema.optional(Schema.Literal(true)),
        /** The capture a spoken take reserved. The others reserve theirs under this row's own id. */
        takeAttemptId: Schema.optional(Schema.String),
        userId: Schema.String,
    })
)
    .index("by_chatId_and_messageId", ["chatId", "messageId"])
    .index("by_chatId_and_status_and_startedAt", ["chatId", "status", "startedAt"])
    .index("by_chatId_and_stopped", ["chatId", "stopped"])
    .index("by_userId_and_runId", ["userId", "runId"]);
