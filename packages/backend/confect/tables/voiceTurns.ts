import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";
import { ProposedDraft } from "../lib/voiceDraft";

export default Table.make(() =>
    Schema.Struct({
        captureAttemptId: Schema.optional(Schema.String),
        attempt: Schema.optional(Schema.Number),
        /** Digest of the ledger the draft was read against. */
        context: Schema.optional(Schema.String),
        failed: Schema.optional(Schema.Boolean),
        order: Schema.Number,
        partial: Schema.optional(ProposedDraft),
        proposed: Schema.optional(ProposedDraft),
        provisional: Schema.optional(Schema.Boolean),
        reply: Schema.optional(Schema.String),
        said: Schema.String,
        takeId: Schema.optional(Schema.String),
        threadId: Id("voiceThreads"),
    })
)
    .index("by_takeId", ["takeId"])
    .index("by_threadId_and_order", ["threadId", "order"]);
