import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export const RowKind = Schema.Literals(["activity", "message"]);

// `body` is JSON text: the library's metadata can hold keys Convex refuses, and equal text means nothing to rewrite.
export default Table.make(() =>
    Schema.Struct({
        body: Schema.String,
        chatId: Id("oriChats"),
        kind: RowKind,
        position: Schema.Number,
    })
).index("by_chatId_and_kind_and_position", ["chatId", "kind", "position"]);
