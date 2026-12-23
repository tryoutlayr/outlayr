import type { Period, SoldTier } from "@outlayr/money/pro-catalog";

import type { PaywallTrigger } from "@/domain/paywall-trigger";
import type { StoreErrorCodes } from "@/domain/store-error";
import { posthog } from "@/lib/posthog";

import type { ConfirmationOutcome, RestoreOutcome } from "./purchase-result";
import type { PaywallMode } from "./sale-state";

type Trigger = typeof PaywallTrigger.Type;

/** Who sees the paywall: the device's region, and whether banks can be linked there. */
interface PaywallAudience {
    country_code: string | null;
    eligible_for_banking: boolean;
}

export interface PaywallViewProperties extends PaywallAudience {
    default_selected_period: Period | null;
    default_selected_tier: SoldTier | null;
    mode: PaywallMode;
    offering_id: string | null;
    trial_days: number | null;
}

interface PaywallAnalyticsEvents {
    entitlement_confirmation_finished: { outcome: ConfirmationOutcome; trigger: Trigger };
    first_week_viewed: Record<string, never>;
    paywall_offerings_failed: StoreErrorCodes & { trigger: Trigger };
    paywall_offerings_ready: PaywallViewProperties & { trigger: Trigger };
    paywall_period_toggled: {
        country_code: string | null;
        from_period: Period | null;
        offering_id: string | null;
        tier: SoldTier | null;
        to_period: Period;
        trigger: Trigger;
    };
    paywall_tier_toggled: PaywallAudience & {
        from_tier: SoldTier | null;
        offering_id: string | null;
        period: Period | null;
        to_tier: SoldTier;
        trigger: Trigger;
    };
    restore_finished: { outcome: RestoreOutcome; trigger: Trigger };
}

// The shared client drops captures while Share analytics is off.
export function trackPaywallEvent<Event extends keyof PaywallAnalyticsEvents>(
    event: Event,
    properties: PaywallAnalyticsEvents[Event]
): void {
    posthog?.capture(event, { ...properties });
}
