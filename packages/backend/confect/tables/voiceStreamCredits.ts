import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// One row is one counted capture that a transcript or clip may spend on the thread.
export default Table.make(() =>
    Schema.Struct({
        dictation: Schema.optional(Schema.String),
        previews: Schema.optional(Schema.Number),
        threadId: Schema.String,
    })
).index("by_threadId", ["threadId"]);
