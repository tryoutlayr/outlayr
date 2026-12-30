import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { SharedProfileLook } from "../lib/syncTables";

// A row outlives the membership (`leftAt`) so a removed member's device is refused instead of syncing into an
// empty ledger of its own under the same profile id.
export default Table.make(() =>
    Schema.Struct({
        joinedAt: Schema.Number,
        leftAt: Schema.NullOr(Schema.Number),
        look: SharedProfileLook,
        memberId: Schema.String,
        ownerId: Schema.String,
        profileId: Schema.String,
        /** When each delete refused lately was made. `whole` ones took an account or a category, so no part stands. */
        refusedDeletes: Schema.optional(Schema.Array(Schema.Struct({ at: Schema.Number, whole: Schema.Boolean }))),
        /** The erase last refused. `servedToMember` reads it to hand the ledger back to that member's phone. */
        refusedErase: Schema.optional(
            Schema.Struct({
                /** The instant the erase stamped on its rows. */
                at: Schema.Number,
                /** `_creationTime` of the newest row handed back. */
                created: Schema.Number,
                /** One per refused erase, later than every tombstone it left on the member's phone. */
                eras: Schema.Array(Schema.Number),
                /** `seq` of the last row handed back. */
                seq: Schema.Number,
            })
        ),
    })
)
    .index("by_profileId_and_memberId", ["profileId", "memberId"])
    .index("by_profileId_and_leftAt", ["profileId", "leftAt"])
    .index("by_memberId_and_leftAt", ["memberId", "leftAt"])
    .index("by_ownerId_and_leftAt", ["ownerId", "leftAt"]);
