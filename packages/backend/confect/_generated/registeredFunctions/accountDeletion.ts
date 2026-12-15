import { ConvexFunctionDefinitions, RegisteredConvexFunction, type RegisteredFunctions } from "@confect/server";
import tableNames from "../tableNames";
import groupLayer from "../../accountDeletion.impl";

const forward = <Ctx, Args, Returns>(handler: (ctx: Ctx, args: Args) => Promise<Returns>) => (ctx: Ctx, args: Args) => handler(ctx, args);

const definitions = ConvexFunctionDefinitions.buildForGroup<typeof import("../../accountDeletion.spec")["default"]>(tableNames, groupLayer);

/**
 * Registration tree consumed by the generated Convex entry point. Implement
 * handlers with `FunctionImpl.make` from `confect/_generated/server`. To invoke
 * a function, pass a leaf from `confect/_generated/refs` to a client or runner
 * rather than importing this tree.
 *
 * @internal
 */
export default {
["onCreate"]: definitions["onCreate"].handler,
["isLive"]: RegisteredConvexFunction.register({ ...definitions["isLive"], handler: forward(definitions["isLive"].handler) }),
["billingPassed"]: RegisteredConvexFunction.register({ ...definitions["billingPassed"], handler: forward(definitions["billingPassed"].handler) }),
["eraseLateWrites"]: RegisteredConvexFunction.register({ ...definitions["eraseLateWrites"], handler: forward(definitions["eraseLateWrites"].handler) }),
["isDeleting"]: RegisteredConvexFunction.register({ ...definitions["isDeleting"], handler: forward(definitions["isDeleting"].handler) }),
["prepare"]: RegisteredConvexFunction.register({ ...definitions["prepare"], handler: forward(definitions["prepare"].handler) }),
["prepareForGuest"]: RegisteredConvexFunction.register({ ...definitions["prepareForGuest"], handler: forward(definitions["prepareForGuest"].handler) }),
["startForGuest"]: RegisteredConvexFunction.register({ ...definitions["startForGuest"], handler: forward(definitions["startForGuest"].handler) }),
["submitGoogleLocalReceipt"]: RegisteredConvexFunction.register({ ...definitions["submitGoogleLocalReceipt"], handler: forward(definitions["submitGoogleLocalReceipt"].handler) }),
["recordAppleRevocation"]: RegisteredConvexFunction.register({ ...definitions["recordAppleRevocation"], handler: forward(definitions["recordAppleRevocation"].handler) }),
["recordCredentialOnly"]: RegisteredConvexFunction.register({ ...definitions["recordCredentialOnly"], handler: forward(definitions["recordCredentialOnly"].handler) }),
["advance"]: RegisteredConvexFunction.register({ ...definitions["advance"], handler: forward(definitions["advance"].handler) }),
["advanceById"]: RegisteredConvexFunction.register({ ...definitions["advanceById"], handler: forward(definitions["advanceById"].handler) }),
["claimBilling"]: RegisteredConvexFunction.register({ ...definitions["claimBilling"], handler: forward(definitions["claimBilling"].handler) }),
["releaseBillingClaim"]: RegisteredConvexFunction.register({ ...definitions["releaseBillingClaim"], handler: forward(definitions["releaseBillingClaim"].handler) }),
["recordBillingErased"]: RegisteredConvexFunction.register({ ...definitions["recordBillingErased"], handler: forward(definitions["recordBillingErased"].handler) }),
["eraseBilling"]: RegisteredConvexFunction.register({ ...definitions["eraseBilling"], handler: forward(definitions["eraseBilling"].handler) }),
["poll"]: RegisteredConvexFunction.register({ ...definitions["poll"], handler: forward(definitions["poll"].handler) }),
["resumeUserId"]: RegisteredConvexFunction.register({ ...definitions["resumeUserId"], handler: forward(definitions["resumeUserId"].handler) }),
["revokeProviderToken"]: RegisteredConvexFunction.register({ ...definitions["revokeProviderToken"], handler: forward(definitions["revokeProviderToken"].handler) }),
["cleanupExpired"]: RegisteredConvexFunction.register({ ...definitions["cleanupExpired"], handler: forward(definitions["cleanupExpired"].handler) }),
["finishAbandoned"]: RegisteredConvexFunction.register({ ...definitions["finishAbandoned"], handler: forward(definitions["finishAbandoned"].handler) }),
["finishJob"]: RegisteredConvexFunction.register({ ...definitions["finishJob"], handler: forward(definitions["finishJob"].handler) }),
["phaseOf"]: RegisteredConvexFunction.register({ ...definitions["phaseOf"], handler: forward(definitions["phaseOf"].handler) }),
["beginFinish"]: RegisteredConvexFunction.register({ ...definitions["beginFinish"], handler: forward(definitions["beginFinish"].handler) }),
["settleFinish"]: RegisteredConvexFunction.register({ ...definitions["settleFinish"], handler: forward(definitions["settleFinish"].handler) }),
} as RegisteredFunctions.FromGroupSpec<typeof import("../../accountDeletion.spec")["default"]>;
