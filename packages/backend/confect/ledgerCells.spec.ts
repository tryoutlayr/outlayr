import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { ProfileId } from "./sync";

export default GroupSpec.make({ experimental_reuseContext: true })
    .addFunction(
        FunctionSpec.publicQuery({
            name: "transferCoverage",
            args: () => ({ minimum: Schema.Number, since: Schema.Number }),
            returns: () => Schema.NullOr(Schema.Boolean),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            name: "build",
            args: () => ({ profileId: Schema.optional(ProfileId) }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "refresh",
            args: () => ({
                days: Schema.Array(Schema.Number),
                run: Schema.optional(Schema.Number),
                userId: Schema.String,
            }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "project",
            args: () => ({ userId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "projectWindow",
            args: () => ({ userId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "rebuild",
            args: () => ({
                step: Schema.NullOr(Schema.Struct({ month: Schema.Number, run: Schema.Number })),
                userId: Schema.String,
            }),
            returns: () => Schema.Null,
        })
    );
