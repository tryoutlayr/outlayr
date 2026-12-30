import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../mcpSchedules.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../mcpSchedules.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["listSchedules"]: RegisteredConvexFunction.register({ ...definitions["listSchedules"], handler: forward(definitions["listSchedules"].handler) }),
["updateSchedule"]: RegisteredConvexFunction.register({ ...definitions["updateSchedule"], handler: forward(definitions["updateSchedule"].handler) }),
["correctPostedCharge"]: RegisteredConvexFunction.register({ ...definitions["correctPostedCharge"], handler: forward(definitions["correctPostedCharge"].handler) }),
["pauseSchedule"]: RegisteredConvexFunction.register({ ...definitions["pauseSchedule"], handler: forward(definitions["pauseSchedule"].handler) }),
["resumeSchedule"]: RegisteredConvexFunction.register({ ...definitions["resumeSchedule"], handler: forward(definitions["resumeSchedule"].handler) }),
["stopSchedule"]: RegisteredConvexFunction.register({ ...definitions["stopSchedule"], handler: forward(definitions["stopSchedule"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../mcpSchedules.spec")["default"]>;
