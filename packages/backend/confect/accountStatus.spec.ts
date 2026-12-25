import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

const UserArgs = () => ({ userId: Schema.String });

export default GroupSpec.make()
    .addFunction(FunctionSpec.internalQuery({ name: "isDeleting", args: UserArgs, returns: () => Schema.Boolean }))
    .addFunction(FunctionSpec.internalQuery({ name: "isLive", args: UserArgs, returns: () => Schema.Boolean }));
