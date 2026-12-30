import * as Cause from "effect/Cause";
import { useState } from "react";

import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { effectiveCapabilityStatus, ownsSyncSwitch } from "@/domain/sync-status";
import { useFreeSyncWaiting } from "@/hooks/use-free-sync-sheet-due";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { cloudRuntime } from "@/lib/cloud-runtime";
import { useLedgerAdoption } from "@/lib/ledger-adoption";
import { notifyFailure } from "@/lib/notify";
import { posthog } from "@/lib/posthog";
import { SILENT } from "@/state/atom-command";
import { turnSyncOffCommand, turnSyncOnCommand } from "@/state/sync-commands";
import { useAtomAction } from "@/state/use-atom-action";

const syncTracked = (on: boolean) => () => posthog?.capture("setting_changed", { enabled: on, setting: "sync" });

/** The one sync switch of a ledger, for Settings and for the Log's "Sync is off" row. */
export function useSyncSwitch(db: Database) {
    const t = useTranslation();
    const { accountId } = useAuthSession();
    const { status, unconfirmed } = useLedgerAdoption();
    const enabled = useMeta(db, "syncEnabled");
    const [busy, setBusy] = useState(false);
    const handlers = {
        onFailure: (cause: Cause.Cause<unknown>) => {
            console.error("Sync switch failed", Cause.squash(cause));
            notifyFailure({ body: t("settings.sync.failedBody"), title: t("settings.sync.failedTitle") });
        },
        onSettled: () => setBusy(false),
    };
    const turnOff = useAtomAction(turnSyncOffCommand, { ...handlers, onSuccess: syncTracked(false) }, SILENT);
    const turnOn = useAtomAction(turnSyncOnCommand, { ...handlers, onSuccess: syncTracked(true) }, SILENT);
    // Opting in sets the flag and resumes, which is the one path that turns a settled device's sync back on.
    const waitingForOptIn = useFreeSyncWaiting();

    const { kind } = effectiveCapabilityStatus({
        accountId,
        cloud: cloudRuntime === null ? "unconfigured" : "configured",
        local: false,
        pending: 0,
        syncedAt: null,
        syncEnabled: enabled,
    });

    const toggle = (next: boolean) => {
        if (accountId === null) {
            return;
        }
        setBusy(true);
        if (next) {
            turnOn({ accountId, db, optIn: waitingForOptIn });
        } else {
            turnOff({ accountId, db });
        }
    };

    return { busy, enabled, kind, owned: !unconfirmed && ownsSyncSwitch(kind, status), toggle, waitingForOptIn };
}
