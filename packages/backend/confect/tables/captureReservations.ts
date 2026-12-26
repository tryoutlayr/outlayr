import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export default Table.make(() =>
    Schema.Struct({
        attemptId: Schema.String,
        expiresAt: Schema.Number,
        monthId: Id("captureMonths"),
        operationId: Schema.String,
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_attemptId", ["attemptId"])
    .index("by_monthId_and_expiresAt", ["monthId", "expiresAt"])
    .index("by_expiresAt", ["expiresAt"]);
