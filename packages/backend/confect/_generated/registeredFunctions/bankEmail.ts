import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../bankEmail.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../bankEmail.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["setup"]: RegisteredConvexFunction.register({ ...definitions["setup"], handler: forward(definitions["setup"].handler) }),
["recent"]: RegisteredConvexFunction.register({ ...definitions["recent"], handler: forward(definitions["recent"].handler) }),
["senders"]: RegisteredConvexFunction.register({ ...definitions["senders"], handler: forward(definitions["senders"].handler) }),
["turnOn"]: RegisteredConvexFunction.register({ ...definitions["turnOn"], handler: forward(definitions["turnOn"].handler) }),
["replaceAddress"]: RegisteredConvexFunction.register({ ...definitions["replaceAddress"], handler: forward(definitions["replaceAddress"].handler) }),
["setPaused"]: RegisteredConvexFunction.register({ ...definitions["setPaused"], handler: forward(definitions["setPaused"].handler) }),
["withdrawConsent"]: RegisteredConvexFunction.register({ ...definitions["withdrawConsent"], handler: forward(definitions["withdrawConsent"].handler) }),
["turnOff"]: RegisteredConvexFunction.register({ ...definitions["turnOff"], handler: forward(definitions["turnOff"].handler) }),
["decideSender"]: RegisteredConvexFunction.register({ ...definitions["decideSender"], handler: forward(definitions["decideSender"].handler) }),
["accept"]: RegisteredConvexFunction.register({ ...definitions["accept"], handler: forward(definitions["accept"].handler) }),
["job"]: RegisteredConvexFunction.register({ ...definitions["job"], handler: forward(definitions["job"].handler) }),
["stillWanted"]: RegisteredConvexFunction.register({ ...definitions["stillWanted"], handler: forward(definitions["stillWanted"].handler) }),
["finish"]: RegisteredConvexFunction.register({ ...definitions["finish"], handler: forward(definitions["finish"].handler) }),
["expire"]: RegisteredConvexFunction.register({ ...definitions["expire"], handler: forward(definitions["expire"].handler) }),
["advance"]: RegisteredConvexFunction.register({ ...definitions["advance"], handler: forward(definitions["advance"].handler) }),
["expireForwarding"]: RegisteredConvexFunction.register({ ...definitions["expireForwarding"], handler: forward(definitions["expireForwarding"].handler) }),
["forget"]: RegisteredConvexFunction.register({ ...definitions["forget"], handler: forward(definitions["forget"].handler) }),
["wantsAddress"]: RegisteredConvexFunction.register({ ...definitions["wantsAddress"], handler: forward(definitions["wantsAddress"].handler) }),
["registered"]: RegisteredConvexFunction.register({ ...definitions["registered"], handler: forward(definitions["registered"].handler) }),
["markLate"]: RegisteredConvexFunction.register({ ...definitions["markLate"], handler: forward(definitions["markLate"].handler) }),
["retryRemoval"]: RegisteredConvexFunction.register({ ...definitions["retryRemoval"], handler: forward(definitions["retryRemoval"].handler) }),
["removalCode"]: RegisteredConvexFunction.register({ ...definitions["removalCode"], handler: forward(definitions["removalCode"].handler) }),
["removed"]: RegisteredConvexFunction.register({ ...definitions["removed"], handler: forward(definitions["removed"].handler) }),
["registerAddress"]: definitions["registerAddress"].handler,
["removeAddress"]: definitions["removeAddress"].handler,
["work"]: definitions["work"].handler,
["settled"]: definitions["settled"].handler,
} as RegisteredFunctions.FromGroupSpec<typeof import("../../bankEmail.spec")["default"]>;
