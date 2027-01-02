import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";

import { addLocalDays, startOfLocalDay } from "./local-day";
import { FREE_ACCOUNTS } from "./pro-limits";

export const REGULAR_ENTRIES = 15;

interface RegularsOfferInput {
    /** Null off the free plan. */
    accountsUsed: number | null;
    dismissed: boolean;
    entries: number;
    /** Another message already holds the Log. */
    messageUp: boolean;
}

// Exactly the cap: over it, after Pro lapsed, "4 of 4" would be false and so would "the ones you have stay free".
export const regularsOfferDue = ({ accountsUsed, dismissed, entries, messageUp }: RegularsOfferInput): boolean =>
    accountsUsed === FREE_ACCOUNTS && !dismissed && !messageUp && entries >= REGULAR_ENTRIES;

/**
 * The first instant whose entries can only be the person's own. Rows keep no mark of an import and only the newest
 * batch is on record, but a file holds the past, so every batch ends on the day of the newest one.
 */
export const ownEntriesSince = (importedAt: number | null, zone = DEVICE_ZONE): number =>
    importedAt === null ? 0 : addLocalDays(startOfLocalDay(importedAt, zone), 1, zone);
