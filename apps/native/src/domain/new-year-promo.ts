import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { SHOWN_THROUGH_DAY } from "./first-week";
import { addLocalDays, startOfLocalDay } from "./local-day";
import type { PaywallTrigger } from "./paywall-trigger";

// December 29 through January 10 in Caracas, which is UTC-4 all year.
const OPENS_MS = Date.UTC(2026, 11, 29, 4);
const CLOSES_MS = Date.UTC(2027, 0, 11, 4);

export const newYearOpen = (nowMs: number): boolean => nowMs >= OPENS_MS && nowMs < CLOSES_MS;

// An allow-list, so onboarding's paywall stays as the onboarding-short-flow experiment started it.
const SEASONAL_TRIGGERS: ReadonlySet<typeof PaywallTrigger.Type> = new Set([
    "accounts",
    "banks",
    "free_plan",
    "monthly_recap",
    "new_year_2027",
    "regular_accounts",
    "settings",
    "usage",
]);

export const newYearPaywall = (trigger: typeof PaywallTrigger.Type, nowMs: number): boolean =>
    newYearOpen(nowMs) && SEASONAL_TRIGGERS.has(trigger);

interface BannerInput {
    /** Epoch ms of the last close, zero when never closed. */
    closedAt: number;
    firstEntryAt: number | null;
    nowMs: number;
    zone?: LedgerZone;
}

/** Closing hides it until the next local day. The first two weeks belong to the first-week card and the tips. */
export function newYearBannerDue({ closedAt, firstEntryAt, nowMs, zone = DEVICE_ZONE }: BannerInput): boolean {
    return (
        newYearOpen(nowMs) &&
        firstEntryAt !== null &&
        firstEntryAt < addLocalDays(nowMs, -SHOWN_THROUGH_DAY, zone) &&
        closedAt < startOfLocalDay(nowMs, zone)
    );
}
