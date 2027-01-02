import { useState } from "react";

import { useMeta } from "@/data/app-meta";
import { useEntryUsage } from "@/data/autolog-cap";
import { useFirstWeek, useRegularEntries } from "@/data/transactions";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { dueAutologNudge } from "@/domain/autolog-cap";
import { regularsOfferDue } from "@/domain/regulars-offer";
import { useFreeAccountsUsed } from "@/hooks/use-pro-gate";
import { useAuthSession } from "@/lib/auth-session";

import { useNewYearDue } from "./components/log-new-year";

/**
 * Whether the Log carries the offer for a regular at the free accounts cap. Settled once, when the plan and the session
 * are known: it never opens under someone using the Log, nor takes the place of a message they just closed.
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
    const [passed, setPassed] = useState(false);

    // Before the session is read, the account's own entries look like somebody else's.
    const known = accountsUsed !== null && gate !== "restoring";
    const reading = known && !passed && !dismissed;
    const week = useFirstWeek(db, accountId, nowMs, reading && !firstWeekDismissed);
    const entries = useRegularEntries(db, accountId, nowMs, reading);
    const messageUp =
        waiting > 0 || dueAutologNudge(usage, access, nudge, nowMs) !== null || week !== null || newYearDue;
    const due = reading && regularsOfferDue({ accountsUsed, dismissed, entries, messageUp });
    if (known && !passed && !due) {
        setPassed(true);
    }
    return due;
}
