import type { RedeemStatus } from "@outlayr/backend/confect/referrals.spec";
import { api } from "@outlayr/backend/convex/_generated/api";

import { convexClient } from "./convex";
import { failureOf } from "./error-ref";

export type Refusal = Exclude<RedeemStatus, "claimed" | "signedOut"> | "offline";

export async function redeemInvite(code: string): Promise<"claimed" | Refusal> {
    try {
        const status = await convexClient().action(api.referrals.redeem, { code, recoveryErrors: true });
        if (status === "signedOut") {
            window.location.assign(`/login?redirect=${encodeURIComponent(`/i/${code.toLowerCase()}`)}`);
            return "unavailable";
        }
        return status;
    } catch (error) {
        const failure = error instanceof Error ? failureOf(error, "details").kind : "server";
        return failure === "offline" || failure === "rateLimited" ? failure : "unavailable";
    }
}
