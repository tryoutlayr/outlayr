import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { DuplicateGroup, OccurrenceRow, Skipped } from "./lib/occurrenceDuplicates";

const cursor = Schema.NullOr(Schema.String);
export const UsersPage = Schema.Struct({ userIds: Schema.Array(Schema.String), cursor });
export const RowsPage = Schema.Struct({ rows: Schema.Array(OccurrenceRow), cursor });
export const Outcome = Schema.Struct({
    localId: Schema.String,
    outcome: Schema.Literals(["kept", "tombstone", "tombstoned"]),
    reason: Schema.optional(Schema.Literals(["missing", "changed", "extras", "fee"])),
    fee: Schema.optional(DuplicateGroup.fields.winner),
});
const ReportGroup = Schema.Struct({
    winner: DuplicateGroup.fields.winner,
    losers: Schema.Array(
        Schema.Struct({
            ...Outcome.fields,
            updatedAt: Schema.Number,
            seq: Schema.Number,
            date: Schema.Number,
            amount: Schema.Number,
            currency: Schema.NullOr(Schema.String),
        })
    ),
});
export const UserReport = Schema.Struct({
    userId: Schema.String,
    groups: Schema.Array(ReportGroup),
    skipped: Schema.Array(Skipped),
});

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalQuery({
            name: "users",
            args: () => ({ cursor }),
            returns: () => UsersPage,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "rows",
            args: () => ({ userId: Schema.String, cursor }),
            returns: () => RowsPage,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "apply",
            args: () => ({ userId: Schema.String, dryRun: Schema.Boolean, groups: Schema.Array(DuplicateGroup) }),
            returns: () => Schema.Array(Outcome),
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "run",
            args: () => ({
                userId: Schema.optional(Schema.String),
                cursor: Schema.optional(cursor),
            }),
            returns: () => Schema.Struct({ reports: Schema.Array(UserReport), cursor }),
        })
    );
