import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export default Table.make(() =>
    Schema.Struct({
        expiresAt: Schema.Number,
        filedAt: Schema.Number,
        operationId: Schema.String,
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_userId_and_operationId", ["userId", "operationId"])
    .index("by_expiresAt", ["expiresAt"]);
