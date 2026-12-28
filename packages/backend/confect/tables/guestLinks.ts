import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/**
 * A guest who signed in, and the account they are now. `guests.forget` deletes it once everything moved and no request
 * the guest had under way can still be running.
 */
export default Table.make(() =>
    Schema.Struct({
        accountId: Schema.String,
        guestId: Schema.String,
        /** The person kept only the account's ledger, so chats that have not moved yet are erased instead. */
        unwanted: Schema.Boolean,
    })
).index("by_guestId", ["guestId"]);
