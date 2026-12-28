import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

/** One reply of Ori while it streams, and for a few minutes after, so a phone that lost it can catch up. */
export default Table.make(() =>
    Schema.Struct({
        /** The last batch stored, so one sent again because its answer was lost is not stored twice. */
        batch: Schema.Number,
        cancelled: Schema.Boolean,
        /** Its row, which stays when the chat is renamed or changes owner. Null for a stop that arrived first. */
        chatId: Schema.NullOr(Id("oriChats")),
        endedAt: Schema.NullOr(Schema.Number),
        /** Its last chunk was one the reply cannot go on after. */
        finished: Schema.Boolean,
        /** The writer renews this. Once it passes, the process that ran the reply is gone. */
        leaseUntil: Schema.Number,
        /** From here on nothing reads or writes the run, even while its chunks are still being deleted. */
        purgeAt: Schema.Number,
        /** The id the phone chose, unique per person only. */
        runId: Schema.String,
        /** How many chunks are stored; the last one's `seq`. */
        tail: Schema.Number,
        userId: Schema.String,
        /** The request that writes it. Null when a stop arrived first. */
        writer: Schema.NullOr(Schema.String),
    })
)
    .index("by_chat_and_run", ["chatId", "runId"])
    .index("by_purgeAt", ["purgeAt"])
    .index("by_user_and_run", ["userId", "runId"]);
