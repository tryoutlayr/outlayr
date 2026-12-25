import type { AccountsOverview } from "@outlayr/money/account-overview";
import { useIsFocused } from "expo-router";
import { useState } from "react";

import { FirstExpenseComposer } from "@/components/first-expense-composer";
import { useMeta } from "@/data/app-meta";
import { profileRegistry } from "@/data/profile-registry";
import type { Database } from "@/db/client";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { posthog } from "@/lib/posthog";
import { useHideTabChrome } from "@/navigation/tab-chrome";
import { deferFirstExpenseCommand } from "@/state/onboarding-commands";
import { useAtomCommand } from "@/state/use-atom-command";

interface FirstExpenseDueInput {
    banks: AccountsOverview | null;
    empty: boolean;
    hasDebts: boolean;
    waiting: number;
    wide: boolean;
}

function useDeferral() {
    // Every profile is its own database, and one answer covers the whole device.
    const registry = profileRegistry();
    const deferred = useMeta(registry, "firstExpenseDeferred");
    const deferFirstExpense = useAtomCommand(deferFirstExpenseCommand);
    // Holds even if the write fails, since the tab bar is hidden until the composer leaves.
    const [closed, setClosed] = useState(false);
    return {
        defer: () => {
            setClosed(true);
            deferFirstExpense(registry);
        },
        deferred: deferred || closed,
    };
}

function useFirstPullPending(db: Database): boolean {
    const { gate } = useAuthSession();
    const syncEnabled = useMeta(db, "syncEnabled");
    const syncedAt = useMeta(db, "syncedAt");
    // Before a signed-in device's first pull, the entries may be on their way. Adoption can put off turning sync on.
    const signedIn = syncEnabled || gate === "signed-in" || gate === "restoring";
    return signedIn && syncedAt === null;
}

/** While `due`, the composer replaces the empty Log and takes the tab bar's room. */
export function useFirstExpenseDue(db: Database, { banks, empty, hasDebts, waiting, wide }: FirstExpenseDueInput) {
    const { defer, deferred } = useDeferral();
    const focused = useIsFocused();
    const syncing = useFirstPullPending(db);
    // Onboarding files the banks someone picks as accounts at zero, which leaves nothing to see here. An inexact zero
    // is a balance still missing its rate.
    const showsMoney = hasDebts || (banks?.rows.some((row) => row.balance !== 0 || !row.exact) ?? false);
    const due = empty && !wide && !deferred && !syncing && !showsMoney && waiting === 0;
    useHideTabChrome(due && focused);
    return { defer, due };
}

export function LogFirstExpense({ onLater }: { onLater: () => void }) {
    const t = useTranslation();
    return (
        <FirstExpenseComposer
            onSaved={() => posthog?.capture("log_empty_entry_saved")}
            onSecondary={onLater}
            secondaryLabel={t("log.firstExpense.later")}
            title={t("log.firstExpense.title")}
        />
    );
}
