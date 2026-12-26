import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// One row is one admitted take that a transcript or clip may spend on the thread.
export default Table.make(() =>
    Schema.Struct({
        dictation: Schema.optional(Schema.String),
        attemptId: Schema.optional(Schema.String),
        captureId: Schema.optional(Schema.String),
        retry: Schema.optional(Schema.Boolean),
        previews: Schema.optional(Schema.Number),
        threadId: Schema.String,
    })
).index("by_threadId", ["threadId"]);
