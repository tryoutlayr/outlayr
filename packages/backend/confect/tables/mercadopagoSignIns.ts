import { Table } from "@confect/core";
import { LinkPlatform } from "@outlayr/banking/provider";
import * as Schema from "effect/Schema";

// A sign-in under way, at most one per person: starting another replaces it.
export default Table.make(() =>
    Schema.Struct({
        // Set once its state came back. The row stays until the link is saved, so disconnecting or erasing the
        // data meanwhile still stops it.
        claimed: Schema.optional(Schema.Boolean),
        expiresAt: Schema.Number,
        platform: LinkPlatform,
        // Only the hash, so reading this table does not let anyone finish a sign-in.
        stateHash: Schema.String,
        userId: Schema.String,
        // The PKCE secret, sealed. It never leaves the server.
        verifier: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_stateHash", ["stateHash"])
    .index("by_expiresAt", ["expiresAt"]);
