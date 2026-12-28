import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../dataErasure.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../dataErasure.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["erase"]: RegisteredConvexFunction.register({ ...definitions["erase"], handler: forward(definitions["erase"].handler) }),
["emptied"]: RegisteredConvexFunction.register({ ...definitions["emptied"], handler: forward(definitions["emptied"].handler) }),
["step"]: RegisteredConvexFunction.register({ ...definitions["step"], handler: forward(definitions["step"].handler) }),
["dropPhoto"]: RegisteredConvexFunction.register({ ...definitions["dropPhoto"], handler: forward(definitions["dropPhoto"].handler) }),
["releasePhotos"]: RegisteredConvexFunction.register({ ...definitions["releasePhotos"], handler: forward(definitions["releasePhotos"].handler) }),
["duePhotos"]: RegisteredConvexFunction.register({ ...definitions["duePhotos"], handler: forward(definitions["duePhotos"].handler) }),
["forgetPhoto"]: RegisteredConvexFunction.register({ ...definitions["forgetPhoto"], handler: forward(definitions["forgetPhoto"].handler) }),
["endPhotos"]: RegisteredConvexFunction.register({ ...definitions["endPhotos"], handler: forward(definitions["endPhotos"].handler) }),
["heldServices"]: RegisteredConvexFunction.register({ ...definitions["heldServices"], handler: forward(definitions["heldServices"].handler) }),
["endServices"]: RegisteredConvexFunction.register({ ...definitions["endServices"], handler: forward(definitions["endServices"].handler) }),
["keepServices"]: RegisteredConvexFunction.register({ ...definitions["keepServices"], handler: forward(definitions["keepServices"].handler) }),
["resume"]: RegisteredConvexFunction.register({ ...definitions["resume"], handler: forward(definitions["resume"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../dataErasure.spec")["default"]>;
