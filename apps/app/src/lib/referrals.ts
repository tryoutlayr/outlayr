import type { RedeemStatus } from "@outlayr/backend/confect/referrals.spec";
import { api } from "@outlayr/backend/convex/_generated/api";

import { convexClient } from "./convex";
import { failureOf } from "./error-ref";

export type Refusal = Exclude<RedeemStatus, "claimed" | "signedOut"> | "offline";

export type RedeemOutcome =
    | { kind: "claimed" }
    | { kind: "offline" }
    | { kind: "rateLimited"; retryAfter?: number }
    | { kind: "unavailable" }
    | { kind: "refused"; status: Exclude<RedeemStatus, "claimed" | "signedOut"> };

export async function redeemInvite(code: string): Promise<RedeemOutcome> {
    try {
        const status = await convexClient().action(api.referrals.redeem, { code, recoveryErrors: true });
        if (status === "claimed") {
            return { kind: "claimed" };
        }
        if (status === "signedOut") {
            window.location.assign(`/login?redirect=${encodeURIComponent(`/i/${code.toLowerCase()}`)}`);
            return { kind: "unavailable" };
        }
        if (status === "rateLimited") {
            return { kind: "rateLimited" };
        }
        return { kind: "refused", status };
    } catch (error) {
        const failure = error instanceof Error ? failureOf(error, "details") : { kind: "server" as const };
        if (failure.kind === "offline") {
            return { kind: "offline" };
        }
        if (failure.kind === "rateLimited") {
            return { kind: "rateLimited", retryAfter: failure.retryAfter };
        }
        if (failure.kind === "unavailable") {
            return { kind: "unavailable" };
        }
        return { kind: "refused", status: "unavailable" };
    }
}
