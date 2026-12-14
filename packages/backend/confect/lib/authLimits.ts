import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import * as Schema from "effect/Schema";

import { components } from "../../convex/_generated/api";

/** Buckets `guests.forgetEmailCaller` drops once they refill. Keys are HMACs, never an address or its hash. */
export const EmailLimit = Schema.Literals([
    "codeFailuresPerCaller",
    "emailAuth",
    "passwordPerAddress",
    "passwordPerCaller",
]);
export const AddressLimit = Schema.Literals(["emailAuth", "passwordPerAddress"]);

const limits = {
    codeFailuresPerCaller: { capacity: 3, kind: "token bucket", period: HOUR, rate: 3 },
    emailAuth: { capacity: 10, kind: "token bucket", period: HOUR, rate: 10 },
    passwordPerAddress: { capacity: 30, kind: "token bucket", period: HOUR, rate: 30 },
    passwordPerCaller: { capacity: 10, kind: "token bucket", period: HOUR, rate: 10 },
} as const;

export const authLimiter = new RateLimiter(components.rateLimiter, limits);

export function emailBucketForgetDelayMs(name: typeof EmailLimit.Type) {
    const { capacity, period, rate } = limits[name];
    return Math.max(HOUR, (period * capacity) / rate);
}
