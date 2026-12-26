import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// One counted capture. The phone names it, so a stream, a retry and a lost answer for one request count it once.
export default Table.make(() =>
    Schema.Struct({
        captureId: Schema.String,
        dictationPreviews: Schema.optional(Schema.Number),
        reuses: Schema.Number,
        userId: Schema.String,
    })
).index("by_userId_and_captureId", ["userId", "captureId"]);
