import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

// Apart from its message, so listing messages never loads up to 900 KB each. Deleted once the message is settled.
export default Table.make(() =>
    Schema.Struct({
        messageId: Id("bankEmailMessages"),
        raw: Schema.instanceOf(ArrayBuffer),
        userId: Schema.String,
    })
)
    .index("by_messageId", ["messageId"])
    .index("by_userId", ["userId"]);
