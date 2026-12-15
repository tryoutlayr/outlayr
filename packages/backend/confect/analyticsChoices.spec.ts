import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

export const SharedBy = Schema.Struct({ email: Schema.String, name: Schema.String });
export const MAX_CRASH_USERS = 100;

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({
                crash: Schema.optional(Schema.Boolean),
                deviceId: Schema.String,
                profileId: Schema.String,
                share: Schema.Boolean,
            }),
            name: "set",
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ deviceId: Schema.String }),
            name: "clear",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ userId: Schema.String }),
            name: "sharedBy",
            returns: () => Schema.NullOr(SharedBy),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ userIds: Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_CRASH_USERS)) }),
            name: "crashReportUsers",
            returns: () => Schema.Array(Schema.String),
        })
    );
