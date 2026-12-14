import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { AddressLimit, EmailLimit } from "./lib/authLimits";

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalAction({
            name: "retire",
            args: () => ({ attempt: Schema.optional(Schema.Number), guestId: Schema.String }),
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
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "forgetUnkeyedAddressBuckets",
            args: () => ({ name: AddressLimit, keys: Schema.Array(Schema.String) }),
            returns: () => Schema.Number,
        })
    );
