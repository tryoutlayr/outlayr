import { HELD_STATES } from "@/lib/billing";

import type { Held } from "./plan-parts";

export function bankSyncVisible(held: Held) {
    if (held.addOn !== null && HELD_STATES.has(held.addOn.state)) {
        return true;
    }
    if (held.state === "lifetime" || held.tier !== "pro") {
        return false;
    }
    return held.state !== "granted" && held.state !== "unbilled" && held.state !== "ended";
}

export function paymentsVisible(held: Held) {
    const stripe = held.store === "stripe";
    if (!stripe) {
        return false;
    }
    if (held.state === "lifetime") {
        return held.payments.length > 0;
    }
    return held.state === "renews" || held.state === "trial" || held.state === "ends";
}

export function cancelVisible(held: Held) {
    return held.state === "renews" && held.store === "stripe" && held.expiresAtMs !== null;
}
