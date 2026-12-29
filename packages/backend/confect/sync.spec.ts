import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import exchangeRates from "./_generated/tables/exchangeRates";
import { HomeHistory } from "./lib/openingCell";
import { OpeningCell, ProfileId, PulledRow, PushRow, SyncedTableName } from "./sync";

const PushResult = Schema.Struct({
    accepted: Schema.Number,
    nextSeq: Schema.Number,
    skipped: Schema.Number,
    superseded: Schema.Number,
});

const PullSinceResult = Schema.Struct({
    cursor: Schema.Number,
    hasMore: Schema.Boolean,
    rows: Schema.Array(PulledRow),
});

const RecentResult = Schema.NullOr(
    Schema.Struct({
        history: Schema.optional(HomeHistory),
        noEarlierTransfers: Schema.optional(Schema.Boolean),
        opening: Schema.Array(OpeningCell),
        packed: Schema.optional(Schema.String),
        prepareWindow: Schema.optional(Schema.Boolean),
        rows: Schema.Array(PulledRow),
        since: Schema.Number,
        // Optional because a web build deployed ahead of Convex must see none.
        through: Schema.optional(Schema.Number),
    })
);
const PackedPage = Schema.Struct({ ...PullSinceResult.fields, packed: Schema.optional(Schema.String) });

export default GroupSpec.make({ experimental_reuseContext: true })
    .addFunction(
        FunctionSpec.publicQuery({
            name: "bootstrap",
            args: () => ({
                accounts: Schema.optional(Schema.Boolean),
                fallbackTables: Schema.optional(Schema.Array(SyncedTableName)),
                home: Schema.optional(Schema.Boolean),
                ifThrough: Schema.optional(Schema.Number),
                since: Schema.optional(Schema.Number),
                tables: Schema.Array(SyncedTableName),
            }),
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        profiles: PullSinceResult,
                        rates: Schema.Array(exchangeRates.Doc),
                        recent: Schema.optional(RecentResult),
                        through: Schema.Number,
                        whole: Schema.optional(PackedPage),
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            name: "push",
            args: () => ({
                /** When this ledger was put into the account on purpose, by adopting it or restoring a backup. */
                broughtAt: Schema.optional(Schema.Finite),
                deviceId: Schema.String,
                profileId: Schema.optional(ProfileId),
                rows: Schema.Array(PushRow),
                /** The device's clock, for how far it is from the server's. Installed builds leave it out. */
                sentAt: Schema.optional(Schema.Finite),
            }),
            returns: () => PushResult,
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            // Null tells a signed-out device to keep its queue; the old mutation keeps throwing for installed builds.
            name: "pushV2",
            args: () => ({
                /** Who the rows are from, not who owns the ledger. A client can resend a call after a new sign-in. */
                accountId: Schema.optional(Schema.String),
                /** When this ledger was put into the account on purpose, by adopting it or restoring a backup. */
                broughtAt: Schema.optional(Schema.Finite),
                deviceId: Schema.String,
                profileId: Schema.optional(ProfileId),
                rows: Schema.Array(PushRow),
                /** The device's clock, for how far it is from the server's. Installed builds leave it out. */
                sentAt: Schema.optional(Schema.Finite),
            }),
            returns: () => Schema.NullOr(PushResult),
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            name: "pullSince",
            args: () => ({
                cursor: Schema.Number,
                limit: Schema.optional(Schema.Number),
                profileId: Schema.optional(ProfileId),
                tables: Schema.optional(Schema.Array(SyncedTableName)),
            }),
            returns: () => PullSinceResult,
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            // Null means signed out, never an empty page that would look like the end of the log.
            name: "pullSinceV2",
            args: () => ({
                compact: Schema.optional(Schema.Union([Schema.Boolean, Schema.Literal(2)])),
                cursor: Schema.Number,
                limit: Schema.optional(Schema.Number),
                profileId: Schema.optional(ProfileId),
                // The first pull of a web seed says what the seed holds, so the server leaves those rows out.
                seeded: Schema.optional(
                    Schema.Struct({
                        since: Schema.Number,
                        tables: Schema.Array(SyncedTableName),
                        through: Schema.Number,
                    })
                ),
                tables: Schema.optional(Schema.Array(SyncedTableName)),
            }),
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        ...PackedPage.fields,
                        /** Tells a device to forget what it keeps beside the rows. */
                        erasedAt: Schema.optional(Schema.Number),
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            name: "pullRecent",
            args: () => ({
                accounts: Schema.optional(Schema.Boolean),
                compact: Schema.optional(Schema.Boolean),
                profileId: Schema.optional(ProfileId),
                since: Schema.Number,
                tables: Schema.Array(SyncedTableName),
            }),
            returns: () => RecentResult,
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            name: "currentSeq",
            args: () => ({ profileId: Schema.optional(ProfileId) }),
            returns: () => Schema.Number,
        })
    );
