import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import * as Schema from "effect/Schema";

import { components } from "../../convex/_generated/api";

export const CALLER_BUCKET_REFILL_MS = HOUR;

/** Buckets keyed on an address and the caller's IP, which `guests.forgetEmailCaller` drops once they refill. */
export const CallerLimit = Schema.Literals(["codeFailuresPerCaller", "passwordPerCaller"]);

export const authLimiter = new RateLimiter(components.rateLimiter, {
    codeFailuresPerCaller: { capacity: 3, kind: "token bucket", period: CALLER_BUCKET_REFILL_MS, rate: 3 },
    emailAuth: { capacity: 10, kind: "token bucket", period: HOUR, rate: 10 },
    passwordPerAddress: { capacity: 30, kind: "token bucket", period: HOUR, rate: 30 },
    passwordPerCaller: { capacity: 10, kind: "token bucket", period: CALLER_BUCKET_REFILL_MS, rate: 10 },
});
