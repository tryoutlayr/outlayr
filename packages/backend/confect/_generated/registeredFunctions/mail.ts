import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../mail.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../mail.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["productNews"]: RegisteredConvexFunction.register({ ...definitions["productNews"], handler: forward(definitions["productNews"].handler) }),
["setProductNews"]: RegisteredConvexFunction.register({ ...definitions["setProductNews"], handler: forward(definitions["setProductNews"].handler) }),
["enrollNews"]: RegisteredConvexFunction.register({ ...definitions["enrollNews"], handler: forward(definitions["enrollNews"].handler) }),
["unsubscribe"]: RegisteredConvexFunction.register({ ...definitions["unsubscribe"], handler: forward(definitions["unsubscribe"].handler) }),
["emailChanged"]: RegisteredConvexFunction.register({ ...definitions["emailChanged"], handler: forward(definitions["emailChanged"].handler) }),
["resumeNews"]: RegisteredConvexFunction.register({ ...definitions["resumeNews"], handler: forward(definitions["resumeNews"].handler) }),
["startNews"]: RegisteredConvexFunction.register({ ...definitions["startNews"], handler: forward(definitions["startNews"].handler) }),
["claimNewsEmail"]: RegisteredConvexFunction.register({ ...definitions["claimNewsEmail"], handler: forward(definitions["claimNewsEmail"].handler) }),
["newsUnsubscribed"]: RegisteredConvexFunction.register({ ...definitions["newsUnsubscribed"], handler: forward(definitions["newsUnsubscribed"].handler) }),
["finishNews"]: RegisteredConvexFunction.register({ ...definitions["finishNews"], handler: forward(definitions["finishNews"].handler) }),
["reconcileNews"]: RegisteredConvexFunction.register({ ...definitions["reconcileNews"], handler: forward(definitions["reconcileNews"].handler) }),
["syncNews"]: RegisteredConvexFunction.register({ ...definitions["syncNews"], handler: forward(definitions["syncNews"].handler) }),
["claimWelcome"]: RegisteredConvexFunction.register({ ...definitions["claimWelcome"], handler: forward(definitions["claimWelcome"].handler) }),
["rememberLanguage"]: RegisteredConvexFunction.register({ ...definitions["rememberLanguage"], handler: forward(definitions["rememberLanguage"].handler) }),
["welcomeRecipient"]: RegisteredConvexFunction.register({ ...definitions["welcomeRecipient"], handler: forward(definitions["welcomeRecipient"].handler) }),
["claimPro"]: RegisteredConvexFunction.register({ ...definitions["claimPro"], handler: forward(definitions["claimPro"].handler) }),
["recipient"]: RegisteredConvexFunction.register({ ...definitions["recipient"], handler: forward(definitions["recipient"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../mail.spec")["default"]>;
