import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../mercadopago.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../mercadopago.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["state"]: RegisteredConvexFunction.register({ ...definitions["state"], handler: forward(definitions["state"].handler) }),
["startLink"]: RegisteredConvexFunction.register({ ...definitions["startLink"], handler: forward(definitions["startLink"].handler) }),
["finishLink"]: RegisteredConvexFunction.register({ ...definitions["finishLink"], handler: forward(definitions["finishLink"].handler) }),
["disconnect"]: RegisteredConvexFunction.register({ ...definitions["disconnect"], handler: forward(definitions["disconnect"].handler) }),
["saveSignIn"]: RegisteredConvexFunction.register({ ...definitions["saveSignIn"], handler: forward(definitions["saveSignIn"].handler) }),
["startedOn"]: RegisteredConvexFunction.register({ ...definitions["startedOn"], handler: forward(definitions["startedOn"].handler) }),
["takeSignIn"]: RegisteredConvexFunction.register({ ...definitions["takeSignIn"], handler: forward(definitions["takeSignIn"].handler) }),
["saveLink"]: RegisteredConvexFunction.register({ ...definitions["saveLink"], handler: forward(definitions["saveLink"].handler) }),
["claimSync"]: RegisteredConvexFunction.register({ ...definitions["claimSync"], handler: forward(definitions["claimSync"].handler) }),
["saveGrant"]: RegisteredConvexFunction.register({ ...definitions["saveGrant"], handler: forward(definitions["saveGrant"].handler) }),
["needReconnect"]: RegisteredConvexFunction.register({ ...definitions["needReconnect"], handler: forward(definitions["needReconnect"].handler) }),
["fileMovements"]: RegisteredConvexFunction.register({ ...definitions["fileMovements"], handler: forward(definitions["fileMovements"].handler) }),
["finishSync"]: RegisteredConvexFunction.register({ ...definitions["finishSync"], handler: forward(definitions["finishSync"].handler) }),
["sync"]: RegisteredConvexFunction.register({ ...definitions["sync"], handler: forward(definitions["sync"].handler) }),
["dispatch"]: RegisteredConvexFunction.register({ ...definitions["dispatch"], handler: forward(definitions["dispatch"].handler) }),
["lapsed"]: RegisteredConvexFunction.register({ ...definitions["lapsed"], handler: forward(definitions["lapsed"].handler) }),
["dropLapsed"]: RegisteredConvexFunction.register({ ...definitions["dropLapsed"], handler: forward(definitions["dropLapsed"].handler) }),
["sweep"]: RegisteredConvexFunction.register({ ...definitions["sweep"], handler: forward(definitions["sweep"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../mercadopago.spec")["default"]>;
