import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

const change = {
    changeId: Schema.String.check(Schema.isMaxLength(200)),
    /** The ledger rows a saved change made or edited, since people correct a proposal before saving it. */
    rowIds: Schema.optional(Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(Schema.isMaxLength(1000))),
};

export const Outcome = Schema.Literals(["dropped", "saved", "undone"]);

export const ChangeOutcome = Schema.Struct({ ...change, outcome: Outcome });

// One row per change a chat ever proposed, apart from the messages: a later turn can repeat a change under the same id,
// and a report can land before the reply that proposed it is stored. No outcome means it is still waiting.
export default Table.make(() =>
    Schema.Struct({ ...change, chatId: Id("oriChats"), outcome: Schema.optional(Outcome) })
).index("by_chatId_and_changeId", ["chatId", "changeId"]);
