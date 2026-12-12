import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export default Table.make(() =>
    Schema.Struct({
        complete: Schema.optional(Schema.Boolean),
        home: Schema.optional(Schema.NullOr(Schema.String)),
        packed: Schema.NullOr(Schema.String),
        since: Schema.Number,
        through: Schema.Number,
        userId: Schema.String,
        version: Schema.optional(Schema.Number),
    })
).index("by_userId", ["userId"]);
