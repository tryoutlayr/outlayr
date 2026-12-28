import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../oriChats.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../oriChats.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["latest"]: RegisteredConvexFunction.register({ ...definitions["latest"], handler: forward(definitions["latest"].handler) }),
["list"]: RegisteredConvexFunction.register({ ...definitions["list"], handler: forward(definitions["list"].handler) }),
["get"]: RegisteredConvexFunction.register({ ...definitions["get"], handler: forward(definitions["get"].handler) }),
["remove"]: RegisteredConvexFunction.register({ ...definitions["remove"], handler: forward(definitions["remove"].handler) }),
["serverTime"]: RegisteredConvexFunction.register({ ...definitions["serverTime"], handler: forward(definitions["serverTime"].handler) }),
["removeAll"]: RegisteredConvexFunction.register({ ...definitions["removeAll"], handler: forward(definitions["removeAll"].handler) }),
["removeGuestChats"]: RegisteredConvexFunction.register({ ...definitions["removeGuestChats"], handler: forward(definitions["removeGuestChats"].handler) }),
["reportOutcomes"]: RegisteredConvexFunction.register({ ...definitions["reportOutcomes"], handler: forward(definitions["reportOutcomes"].handler) }),
["loadRows"]: RegisteredConvexFunction.register({ ...definitions["loadRows"], handler: forward(definitions["loadRows"].handler) }),
["outcomes"]: RegisteredConvexFunction.register({ ...definitions["outcomes"], handler: forward(definitions["outcomes"].handler) }),
["accept"]: RegisteredConvexFunction.register({ ...definitions["accept"], handler: forward(definitions["accept"].handler) }),
["spendTake"]: RegisteredConvexFunction.register({ ...definitions["spendTake"], handler: forward(definitions["spendTake"].handler) }),
["admit"]: RegisteredConvexFunction.register({ ...definitions["admit"], handler: forward(definitions["admit"].handler) }),
["withdraw"]: RegisteredConvexFunction.register({ ...definitions["withdraw"], handler: forward(definitions["withdraw"].handler) }),
["end"]: RegisteredConvexFunction.register({ ...definitions["end"], handler: forward(definitions["end"].handler) }),
["deadRun"]: RegisteredConvexFunction.register({ ...definitions["deadRun"], handler: forward(definitions["deadRun"].handler) }),
["bury"]: RegisteredConvexFunction.register({ ...definitions["bury"], handler: forward(definitions["bury"].handler) }),
["replies"]: RegisteredConvexFunction.register({ ...definitions["replies"], handler: forward(definitions["replies"].handler) }),
["recordOutcomes"]: RegisteredConvexFunction.register({ ...definitions["recordOutcomes"], handler: forward(definitions["recordOutcomes"].handler) }),
["saveRows"]: RegisteredConvexFunction.register({ ...definitions["saveRows"], handler: forward(definitions["saveRows"].handler) }),
["updateRun"]: RegisteredConvexFunction.register({ ...definitions["updateRun"], handler: forward(definitions["updateRun"].handler) }),
["getRun"]: RegisteredConvexFunction.register({ ...definitions["getRun"], handler: forward(definitions["getRun"].handler) }),
["activeRun"]: RegisteredConvexFunction.register({ ...definitions["activeRun"], handler: forward(definitions["activeRun"].handler) }),
["trimChat"]: RegisteredConvexFunction.register({ ...definitions["trimChat"], handler: forward(definitions["trimChat"].handler) }),
["drainChat"]: RegisteredConvexFunction.register({ ...definitions["drainChat"], handler: forward(definitions["drainChat"].handler) }),
["resumeDrains"]: RegisteredConvexFunction.register({ ...definitions["resumeDrains"], handler: forward(definitions["resumeDrains"].handler) }),
["forgetUser"]: RegisteredConvexFunction.register({ ...definitions["forgetUser"], handler: forward(definitions["forgetUser"].handler) }),
["forgetIdleGuests"]: RegisteredConvexFunction.register({ ...definitions["forgetIdleGuests"], handler: forward(definitions["forgetIdleGuests"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../oriChats.spec")["default"]>;
