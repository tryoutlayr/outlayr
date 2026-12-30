import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../guests.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../guests.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["link"]: RegisteredConvexFunction.register({ ...definitions["link"], handler: forward(definitions["link"].handler) }),
["resumeLinks"]: RegisteredConvexFunction.register({ ...definitions["resumeLinks"], handler: forward(definitions["resumeLinks"].handler) }),
["retire"]: RegisteredConvexFunction.register({ ...definitions["retire"], handler: forward(definitions["retire"].handler) }),
["settleRetirement"]: RegisteredConvexFunction.register({ ...definitions["settleRetirement"], handler: forward(definitions["settleRetirement"].handler) }),
["forget"]: RegisteredConvexFunction.register({ ...definitions["forget"], handler: forward(definitions["forget"].handler) }),
["forgetCaller"]: RegisteredConvexFunction.register({ ...definitions["forgetCaller"], handler: forward(definitions["forgetCaller"].handler) }),
["spendEmailCaller"]: RegisteredConvexFunction.register({ ...definitions["spendEmailCaller"], handler: forward(definitions["spendEmailCaller"].handler) }),
["forgetEmailCaller"]: RegisteredConvexFunction.register({ ...definitions["forgetEmailCaller"], handler: forward(definitions["forgetEmailCaller"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../guests.spec")["default"]>;
