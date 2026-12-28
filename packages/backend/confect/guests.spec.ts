import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { EmailLimit } from "./lib/authLimits";

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalMutation({
            name: "link",
            args: () => ({ accountId: Schema.String, guestId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ name: "resumeLinks", args: () => ({}), returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalAction({
            name: "retire",
            args: () => ({ attempt: Schema.optional(Schema.Number), guestId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "settleRetirement",
            args: () => ({ attempt: Schema.Number, confirmed: Schema.Boolean, guestId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "forget",
            args: () => ({ guestId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "forgetCaller",
            args: () => ({ key: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "spendEmailCaller",
            args: () => ({ key: Schema.String, name: EmailLimit, refund: Schema.Boolean }),
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "forgetEmailCaller",
            args: () => ({ key: Schema.String, name: EmailLimit }),
            returns: () => Schema.Null,
        })
    );
