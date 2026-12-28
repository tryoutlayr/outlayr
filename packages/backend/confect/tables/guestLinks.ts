import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

/**
 * A guest who signed in, and the account they are now. `guests.forget` deletes it once everything moved, the guest is
 * erased upstream, and no request the guest had under way can still be running.
 */
export default Table.make(() =>
    Schema.Struct({
        accountId: Schema.String,
        guestId: Schema.String,
        /** The `guests.retire` that is due or running, or null once RevenueCat and PostHog both confirmed. */
        retirement: Schema.NullOr(Schema.Struct({ attempt: Schema.Number, jobId: Id("_scheduled_functions") })),
        /** The person kept only the account's ledger, so chats that have not moved yet are erased instead. */
        unwanted: Schema.Boolean,
    })
).index("by_guestId", ["guestId"]);
