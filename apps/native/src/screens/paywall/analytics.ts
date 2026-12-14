import type { PaywallTrigger } from "@/domain/paywall-trigger";
import type { StoreErrorCodes } from "@/domain/store-error";
import { posthog } from "@/lib/posthog";

import type { ConfirmationOutcome, RestoreOutcome } from "./purchase-result";

type Trigger = typeof PaywallTrigger.Type;

interface PaywallAnalyticsEvents {
    entitlement_confirmation_finished: { outcome: ConfirmationOutcome; trigger: Trigger };
    first_week_viewed: Record<string, never>;
    paywall_offerings_failed: StoreErrorCodes & { trigger: Trigger };
    paywall_offerings_ready: { offering_id: string | null; trigger: Trigger };
    restore_finished: { outcome: RestoreOutcome; trigger: Trigger };
}

// The shared client drops captures while Share analytics is off.
export function trackPaywallEvent<Event extends keyof PaywallAnalyticsEvents>(
    event: Event,
    properties: PaywallAnalyticsEvents[Event]
): void {
    posthog?.capture(event, { ...properties });
}
