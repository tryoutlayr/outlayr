import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";

const AutomaticEntries = Schema.Struct({
    resetsAt: Schema.Number,
    startsAt: Schema.Number,
    timeZone: Schema.String,
    used: Schema.Number,
});

export const SyncEntries = Schema.Struct({
    accountId: Schema.String,
    legacy: Schema.optional(Schema.Struct({ at: Schema.Number, used: Schema.Number })),
    operations: Schema.Array(Schema.Struct({ filedAt: Schema.Number, id: Schema.String })),
});

const Bucket = Schema.Struct({
    capacity: Schema.Number,
    kind: Schema.Literals(["token bucket", "fixed window"]),
    period: Schema.Number,
    rate: Schema.Number,
    ts: Schema.Number,
    value: Schema.Number,
});

export default GroupSpec.make({ experimental_reuseContext: true })
    .addFunction(
        FunctionSpec.publicQuery({
            name: "mine",
            args: () => ({ accountId: Schema.optional(Schema.String) }),
            returns: () =>
                Schema.Union([
                    Schema.Null,
                    Schema.Struct({
                        automaticEntries: AutomaticEntries,
                        captures: Bucket,
                        csvImport: Schema.NullOr(Bucket),
                        enrichment: Bucket,
                        pro: Schema.Boolean,
                        receiptScan: Bucket,
                        voiceEntry: Bucket,
                    }),
                ]),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => SyncEntries.fields,
            name: "syncAutomaticEntries",
            returns: () => AutomaticEntries,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ attemptId: Schema.String, confirmed: Schema.Boolean }),
            name: "settle",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ monthId: Id("captureMonths") }),
            name: "closeMonth",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => ({}), name: "prune", returns: () => Schema.Null }));
