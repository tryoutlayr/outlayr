import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export const MAX_CHANGE_ROWS = 700;

const change = {
    changeId: Schema.String.check(Schema.isMaxLength(200)),
    /**
     * The ledger rows a saved change made or edited, since people correct a proposal before saving it. The longest
     * purchase has 600 installments, and a whole report of these has to fit in one transaction.
     */
    rowIds: Schema.optional(
        Schema.Array(Schema.String.check(Schema.isMaxLength(100))).check(Schema.isMaxLength(MAX_CHANGE_ROWS))
    ),
};

export const Outcome = Schema.Literals(["dropped", "saved", "undone"]);

export const ChangeOutcome = Schema.Struct({ ...change, outcome: Outcome });

// One row per change a chat proposed, apart from the messages: a later turn can repeat a change under the same id. No
// outcome means it is still waiting.
export default Table.make(() => Schema.Struct({ ...change, chatId: Id("oriChats"), outcome: Schema.optional(Outcome) }))
    .index("by_chatId", ["chatId"])
    .index("by_chatId_and_changeId", ["chatId", "changeId"]);
