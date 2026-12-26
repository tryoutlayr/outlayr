import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export default Table.make(() =>
    Schema.Struct({
        closed: Schema.Boolean,
        legacyUsed: Schema.Number,
        resetsAt: Schema.Number,
        startsAt: Schema.Number,
        timeZone: Schema.String,
        used: Schema.Number,
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_resetsAt", ["resetsAt"]);
