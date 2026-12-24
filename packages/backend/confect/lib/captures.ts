import type { RateLimitConfig, RateLimitError } from "@convex-dev/rate-limiter";
import { calculateRateLimit, DAY, isRateLimitError, RateLimiter } from "@convex-dev/rate-limiter";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { components } from "../../convex/_generated/api";
import type { ActionCtx, MutationCtx } from "../../convex/_generated/server";
import { isPro } from "../revenuecat";
import { refuse } from "./aiGate";
import { perUserBurst } from "./limits";

const CAPTURE_WINDOW_MS = 30 * DAY;
// The bucket keeps the size open windows were filled at, and FREE_CAPTURES caps what a window has spent,
// so a new allowance counts captures already taken in the window. FREE_CAPTURES must stay at 20 or under.
const CAPTURE_BUCKET = 30;
// Buckets once sized to an allowance of 10 sit below 10 and count down from it until their window refills them.
// They hold no more than 10, so raising FREE_CAPTURES waits until 30 days after this deploy.
const INTERIM_BUCKET = 10;

export const FREE_CAPTURE_CONFIG: RateLimitConfig = {
    kind: "fixed window",
    period: CAPTURE_WINDOW_MS,
    rate: CAPTURE_BUCKET,
};

const freeCapturesSpent = (value: number) => (value < INTERIM_BUCKET ? INTERIM_BUCKET - value : CAPTURE_BUCKET - value);

/** The free bucket as clients read it: the allowance, and what this window has left of it. */
export const asFreeAllowance = <B extends { value: number }>(bucket: B) => ({
    ...bucket,
    capacity: FREE_CAPTURES,
    rate: FREE_CAPTURES,
    value: Math.max(0, FREE_CAPTURES - freeCapturesSpent(bucket.value)),
});

export const captureLimiter = new RateLimiter(components.rateLimiter, {
    capturesFree: FREE_CAPTURE_CONFIG,
});

export const admitCapture = Effect.fn("Captures.admitCapture")(function* admitCapture(
    ctx: MutationCtx,
    identity: Pick<UserIdentity, "subject" | "tokenIdentifier">,
    admitGlobal: Effect.Effect<{ ok: boolean; retryAfter?: number }>
) {
    const pro = yield* isPro(ctx, identity.subject);
    if (!pro) {
        const key = identity.tokenIdentifier;
        const stored = yield* Effect.promise(() => captureLimiter.getValue(ctx, "capturesFree", { key }));
        const { value } = calculateRateLimit(stored, FREE_CAPTURE_CONFIG, yield* Clock.currentTimeMillis);
        if (freeCapturesSpent(value) >= FREE_CAPTURES) {
            return "notEntitled" as const;
        }
        const taken = yield* Effect.promise(() => captureLimiter.limit(ctx, "capturesFree", { key }));
        if (!taken.ok) {
            return "notEntitled" as const;
        }
    }
    const global = yield* admitGlobal;
    if (!global.ok) {
        const data: RateLimitError = { kind: "RateLimited", name: "global", retryAfter: global.retryAfter ?? 0 };
        return yield* Effect.die(new ConvexError(data));
    }
    return "ok" as const;
});

type CaptureBurst = "receiptScan" | "voiceEntry";

interface CaptureAllowance<E, R> {
    readonly admit: Effect.Effect<Effect.Success<ReturnType<typeof admitCapture>>, E, R>;
    readonly burst: CaptureBurst;
}

export const takeBurst = Effect.fn("Captures.takeBurst")(function* takeBurst(
    ctx: ActionCtx | MutationCtx,
    caller: Pick<UserIdentity, "subject" | "tokenIdentifier">,
    burst: CaptureBurst
) {
    const config = yield* perUserBurst(burst, yield* isPro(ctx, caller.subject));
    return yield* Effect.promise(() =>
        captureLimiter.limit(ctx, `${burst}PerUser`, { config, key: caller.tokenIdentifier })
    );
});

export const settleAdmission = Effect.fn("Captures.settleAdmission")(function* settleAdmission<E, R>(
    admit: Effect.Effect<"notEntitled" | "ok" | "rateLimited", E, R>
) {
    const admitted = yield* admit.pipe(
        Effect.catchDefect((defect) =>
            isRateLimitError(defect) ? Effect.succeed("rateLimited" as const) : Effect.die(defect)
        )
    );
    if (admitted !== "ok") {
        return yield* refuse(admitted);
    }
});

export const withinCaptureAllowance = Effect.fn("Captures.withinAllowance")(function* withinCaptureAllowance<E, R>(
    ctx: ActionCtx,
    caller: Pick<UserIdentity, "subject" | "tokenIdentifier">,
    allowance: CaptureAllowance<E, R>
) {
    const burst = yield* takeBurst(ctx, caller, allowance.burst);
    if (!burst.ok) {
        return yield* refuse("rateLimited");
    }
    yield* settleAdmission(allowance.admit);
});
