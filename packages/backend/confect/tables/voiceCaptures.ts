import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// Bounds provider work across takes, including on Pro. Only the monthly ledger records usage.
export default Table.make(() =>
    Schema.Struct({
        captureId: Schema.String,
        dictationPreviews: Schema.optional(Schema.Number),
        reuses: Schema.Number,
        userId: Schema.String,
    })
).index("by_userId_and_captureId", ["userId", "captureId"]);
