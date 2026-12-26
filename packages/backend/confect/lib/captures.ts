import type { RateLimitError } from "@convex-dev/rate-limiter";
import { isRateLimitError } from "@convex-dev/rate-limiter";
import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { internal } from "../../convex/_generated/api";
import type { ActionCtx, MutationCtx } from "../../convex/_generated/server";
import type { CaptureAttempt } from "../receiptScan.spec";
import { isPro } from "../revenuecat";
import { refuse } from "./aiGate";
import { captureLimiter, reserve } from "./captureUsage";
import { perUserBurst } from "./limits";

export { captureLimiter, FREE_CAPTURE_CONFIG } from "./captureUsage";

export const newAttempt = (captureId?: string): CaptureAttempt => ({ attemptId: crypto.randomUUID(), captureId });

export function settleAttempt(ctx: ActionCtx, attemptId: string | undefined, confirmed: boolean) {
    return attemptId === undefined
        ? Effect.void
        : Effect.promise((): Promise<null> => ctx.runMutation(internal.limits.settle, { attemptId, confirmed }));
}

export const admitCapture = Effect.fn("Captures.admitCapture")(function* admitCapture(
    ctx: MutationCtx,
    identity: Pick<UserIdentity, "subject" | "tokenIdentifier">,
    admitGlobal: Effect.Effect<{ ok: boolean; retryAfter?: number }>,
    attempt: CaptureAttempt = newAttempt()
) {
    if (attempt.captureId !== undefined && (attempt.captureId.length === 0 || attempt.captureId.length > 128)) {
        return "notEntitled" as const;
    }
    if (!(yield* isPro(ctx, identity.subject))) {
        const now = yield* Clock.currentTimeMillis;
        const status = yield* Effect.promise(() => reserve(ctx, identity, attempt, now));
        if (status !== "ok") {
            return status;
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
