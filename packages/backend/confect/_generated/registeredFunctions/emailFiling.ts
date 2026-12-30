import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../emailFiling.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../emailFiling.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["fileEmailRead"]: RegisteredConvexFunction.register({ ...definitions["fileEmailRead"], handler: forward(definitions["fileEmailRead"].handler) }),
["moveQuestions"]: RegisteredConvexFunction.register({ ...definitions["moveQuestions"], handler: forward(definitions["moveQuestions"].handler) }),
["sources"]: RegisteredConvexFunction.register({ ...definitions["sources"], handler: forward(definitions["sources"].handler) }),
["answerMove"]: RegisteredConvexFunction.register({ ...definitions["answerMove"], handler: forward(definitions["answerMove"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../emailFiling.spec")["default"]>;
