import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import RefreshIcon from "@hugeicons/core-free-icons/RefreshIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { archiveExport } from "@/components/dashboard/settings/data/archive-export";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { RecoveryMessage, useQueryRecovery } from "@/components/ui/recovery";
import { toast } from "@/components/ui/toast";
import { useJob } from "@/lib/job";
import type { JobState } from "@/lib/job";
import { syncNow } from "@/lib/sync-now";
import { ConnectionLost } from "@/lib/sync-status";

import { isRowDrawn, rowIcon } from "./list";
import type { PaletteRow } from "./list";

const Done = ({ children }: { children: ReactNode }) => (
    <span className="text-app-label flex shrink-0 items-center gap-1.5">
        <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={1.8} />
        {children}
    </span>
);

const Aside = ({ children }: { children: ReactNode }) => <span className="text-app-label shrink-0">{children}</span>;

const EXPORT = "job-export";
const SYNC = "job-sync";

/** Drawn as a button, but the row itself is what retries. */
export const RetryMark = ({ children }: { children: ReactNode }) => (
    <span className="border-app-rule bg-app-bg text-app-ink text-app-label rounded-app-sm shrink-0 border px-2 py-0.5">
        {children}
    </span>
);

/** The two commands that take a while. Their rows read the shared run, so closing the palette loses nothing. */
export function useJobRows() {
    const copy = useIntlayer("dashboard-palette");
    const { export: exporting } = useIntlayer("dashboard-data");
    const sync = useIntlayer("dashboard-sync");
    const committer = useLedgerCommitter();
    const archive = useJob(archiveExport);
    const sending = useJob(syncNow);
    const archiveRecovery = useQueryRecovery(archive.error);
    const syncRecovery = useQueryRecovery(sending.error);

    const textOf = (error: Error, failed: string) =>
        error instanceof ConnectionLost ? exporting.connectionLost.value : failed;
    const report = async (value: string, run: Promise<JobState>, words: { done: string; failed: string }) => {
        const { error } = await run;
        // The row says it while it is on screen. Closed, on another page or searched away, nothing else would.
        if (isRowDrawn(value)) {
            return;
        }
        if (error) {
            toast.error(textOf(error, words.failed));
        } else {
            toast(words.done);
        }
    };
    const rowOf = (
        state: JobState,
        recovery: ReturnType<typeof useQueryRecovery>,
        words: { done: string; failed: string; running: string; runningNow: string }
    ): Pick<PaletteRow, "aside" | "detail" | "pending" | "said" | "verb"> => {
        switch (state.status) {
            case "running": {
                return { aside: <Aside>{words.running}</Aside>, pending: words.runningNow, said: words.running };
            }
            case "done": {
                return { aside: <Done>{words.done}</Done>, said: words.done };
            }
            case "failed": {
                return {
                    aside: <RetryMark>{copy.verbs.retry}</RetryMark>,
                    detail: recovery.failure ? (
                        <RecoveryMessage failure={recovery.failure} />
                    ) : (
                        textOf(state.error, words.failed)
                    ),
                    said: textOf(state.error, words.failed),
                    verb: "retry",
                };
            }
            default: {
                return {};
            }
        }
    };
    const exportWords = {
        done: copy.exported.value,
        failed: exporting.failed.value,
        running: copy.exporting.value,
        runningNow: copy.exportRunning.value,
    };
    const syncWords = {
        done: copy.synced.value,
        failed: sync.syncFailed.value,
        running: copy.syncing.value,
        runningNow: copy.syncRunning.value,
    };
    const exportRow: PaletteRow = {
        icon: rowIcon(Download01Icon),
        label: exporting.exportArchive.value,
        run: () => (archiveRecovery.limited ? undefined : report(EXPORT, archiveExport.start(), exportWords)),
        value: EXPORT,
        ...rowOf(archive, archiveRecovery, exportWords),
    };
    const syncRow: PaletteRow = {
        icon: rowIcon(RefreshIcon),
        label: sync.syncNow.value,
        run: () => (syncRecovery.limited ? undefined : report(SYNC, syncNow.start(committer), syncWords)),
        value: SYNC,
        ...rowOf(sending, syncRecovery, syncWords),
    };
    return { exportRow, syncRow };
}
