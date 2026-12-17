import { failureOf } from "./error-ref";
import type { FailureDetails } from "./error-ref";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

export type RetryWait = { count: number; unit: "minutes" | "seconds" } | { unit: "shortly" };

export function detailsOf(cause: unknown): FailureDetails {
    return cause instanceof Error ? failureOf(cause, "details") : { kind: "server" };
}

export function isRecoveryError(cause: unknown) {
    const { kind } = detailsOf(cause);
    return kind === "rateLimited" || kind === "unavailable";
}

export function retryWait(retryAfter: number | undefined): RetryWait {
    if (retryAfter === undefined || !Number.isFinite(retryAfter) || retryAfter <= 0) {
        return { unit: "shortly" };
    }
    if (retryAfter < MINUTE_MS) {
        return { count: Math.max(1, Math.ceil(retryAfter / SECOND_MS)), unit: "seconds" };
    }
    return { count: Math.max(1, Math.ceil(retryAfter / MINUTE_MS)), unit: "minutes" };
}

export function retryDeadline(retryAfter: number | undefined, now = Date.now()) {
    if (retryAfter === undefined || !Number.isFinite(retryAfter) || retryAfter <= 0) {
        return null;
    }
    return now + retryAfter;
}

export function testCooldownUntil(testedAt: number | undefined, cooldownMs: number) {
    return testedAt === undefined ? null : testedAt + cooldownMs;
}

export function testCooldown(testedAt: number | undefined, cooldownMs: number, now: number) {
    const until = testCooldownUntil(testedAt, cooldownMs);
    if (until === null || until <= now) {
        return null;
    }
    return { until, wait: retryWait(until - now) };
}
