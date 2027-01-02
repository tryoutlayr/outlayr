import { useSegments } from "expo-router";
import { useState } from "react";

import { useMeta } from "@/data/app-meta";
import { useEntryUsage } from "@/data/autolog-cap";
import { useFirstWeek, useRegularEntries } from "@/data/transactions";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { dueAutologNudge } from "@/domain/autolog-cap";
import { regularsOfferDue } from "@/domain/regulars-offer";
import { useFreeAccountsUsed } from "@/hooks/use-pro-gate";
import { useProConfirmed } from "@/hooks/use-pro-locked";
import { useAuthSession } from "@/lib/auth-session";

import { useNewYearDue } from "./components/log-new-year";
import { LOG_TAB } from "./log-scroll";

/**
 * Whether the Log carries the offer for a regular at the free accounts cap. Settled once per visit to the Log: it never
 * opens under someone using it, nor takes the place of a message they just closed.
 */
export function useRegularsOffer(db: Database, waiting: number): boolean {
    const nowMs = useNow();
    const { accountId, gate } = useAuthSession();
    const accountsUsed = useFreeAccountsUsed();
    const dismissed = useMeta(db, "regularsOfferDismissed");
    const { usage } = useEntryUsage(db);
    const access = useMeta(db, "autologAccess");
    const nudge = useMeta(db, "autologNudge");
    const firstWeekDismissed = useMeta(db, "firstWeekDismissed");
    const newYearDue = useNewYearDue(db);
    const onPro = useProConfirmed();
    const [passed, setPassed] = useState(false);
    const segments: readonly string[] = useSegments();
    const otherTab = segments[0] === "(tabs)" && segments[1] !== LOG_TAB;

    // Before the session is read, the account's own entries look like somebody else's.
    const known = accountsUsed !== null && gate !== "restoring";
    const reading = known && !passed && !dismissed;
    const week = useFirstWeek(db, accountId, nowMs, reading && !firstWeekDismissed);
    const entries = useRegularEntries(db, accountId, nowMs, reading);
    const messageUp =
        waiting > 0 || dueAutologNudge(usage, access, nudge, nowMs) !== null || week !== null || newYearDue;
    const due = reading && regularsOfferDue({ accountsUsed, dismissed, entries, messageUp });
    const settled = !otherTab && !due && (known || onPro);
    if (passed ? otherTab : settled) {
        setPassed(!passed);
    }
    return due;
}
