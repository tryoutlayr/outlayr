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
