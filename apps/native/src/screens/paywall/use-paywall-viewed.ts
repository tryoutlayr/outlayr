import { countBucket } from "@outlayr/money/count-bucket";
import { useFocusEffect } from "expo-router";
import { useState } from "react";

import type { PaywallTrigger } from "@/domain/paywall-trigger";
import { useLatest } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";

import type { PaywallViewProperties } from "./analytics";

/**
 * One event per focus, sent at once. Plans usually load later, so their fields can be null here and
 * paywall_offerings_ready repeats them. Reporting on load instead would move the metric paywall experiments count.
 */
export function usePaywallViewed(
    trigger: typeof PaywallTrigger.Type,
    waiting: number | undefined,
    properties: PaywallViewProperties
) {
    const latest = useLatest(properties);
    // The compiler would key the focus effect on `latest.current` and count a view for every change to it.
    const [read] = useState(() => () => latest.current);
    useFocusEffect(() => {
        const view = { ...read(), trigger };
        posthog?.capture(
            "paywall_viewed",
            trigger === "autolog" && waiting !== undefined ? { ...view, waiting: countBucket(waiting) } : view
        );
    });
}
