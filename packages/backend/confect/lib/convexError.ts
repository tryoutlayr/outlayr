import { ConvexError } from "convex/values";
import * as Effect from "effect/Effect";

export const dieAsConvexError = (error: { readonly message: string }) => Effect.die(new ConvexError(error.message));

export const recoveryError = (code: "RATE_LIMITED" | "UNAVAILABLE", retryAfter?: number) =>
    Effect.die(new ConvexError(retryAfter === undefined ? { code } : { code, retryAfter }));

export function providerFailure<A, E>(error: { reason: string; status?: number }, fallback: Effect.Effect<A, E>) {
    if (error.reason === "rateLimited" || error.status === 429) {
        return recoveryError("RATE_LIMITED");
    }
    if (error.reason === "transport" || error.status === 408 || (error.status ?? 0) >= 500) {
        return recoveryError("UNAVAILABLE");
    }
    return fallback;
}
