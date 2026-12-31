import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import RefreshIcon from "@hugeicons/core-free-icons/RefreshIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { archiveExport } from "@/components/dashboard/settings/data/archive-export";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { RecoveryMessage, useQueryRecovery } from "@/components/ui/recovery";
import { useJob } from "@/lib/job";
import type { JobState } from "@/lib/job";
import { syncNow } from "@/lib/sync-now";
import { ConnectionLost } from "@/lib/sync-status";

import { paletteIsOpen } from "../palette-open";
import { rowIcon } from "./list";
import type { PaletteRow } from "./list";

const Done = ({ children }: { children: ReactNode }) => (
    <span className="text-app-label flex shrink-0 items-center gap-1.5">
        <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={1.8} />
        {children}
    </span>
);

const Aside = ({ children }: { children: ReactNode }) => <span className="text-app-label shrink-0">{children}</span>;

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
    const report = async (run: Promise<JobState>, failed: string) => {
        const { error } = await run;
        // The row says it while the palette is open. Closed, nothing else would.
        if (error && !paletteIsOpen()) {
            toast.error(textOf(error, failed));
        }
    };
    const rowOf = (
        state: JobState,
        recovery: ReturnType<typeof useQueryRecovery>,
        words: { done: ReactNode; failed: string; running: ReactNode; runningNow: string }
    ): Pick<PaletteRow, "aside" | "detail" | "pending" | "verb"> => {
        switch (state.status) {
            case "running": {
                return { aside: <Aside>{words.running}</Aside>, pending: words.runningNow };
            }
            case "done": {
                return { aside: <Done>{words.done}</Done> };
            }
            case "failed": {
                return {
                    aside: <RetryMark>{copy.verbs.retry}</RetryMark>,
                    detail: recovery.failure ? (
                        <RecoveryMessage failure={recovery.failure} />
                    ) : (
                        textOf(state.error, words.failed)
                    ),
                    verb: "retry",
                };
            }
            default: {
                return {};
            }
        }
    };
    const exportRow: PaletteRow = {
        icon: rowIcon(Download01Icon),
        label: exporting.exportArchive.value,
        run: () => (archiveRecovery.limited ? undefined : report(archiveExport.start(), exporting.failed.value)),
        value: "job-export",
        ...rowOf(archive, archiveRecovery, {
            done: copy.exported,
            failed: exporting.failed.value,
            running: copy.exporting,
            runningNow: copy.exportRunning.value,
        }),
    };
    const syncRow: PaletteRow = {
        icon: rowIcon(RefreshIcon),
        label: sync.syncNow.value,
        run: () => (syncRecovery.limited ? undefined : report(syncNow.start(committer), sync.failed.value)),
        value: "job-sync",
        ...rowOf(sending, syncRecovery, {
            done: copy.synced,
            failed: sync.failed.value,
            running: copy.syncing,
            runningNow: copy.syncRunning.value,
        }),
    };
    const statuses = [
        { done: copy.exported.value, failed: exporting.failed.value, running: copy.exporting.value, state: archive },
        { done: copy.synced.value, failed: sync.failed.value, running: copy.syncing.value, state: sending },
    ].flatMap(({ done, failed, running, state }) => {
        switch (state.status) {
            case "done": {
                return [done];
            }
            case "failed": {
                return [textOf(state.error, failed)];
            }
            case "running": {
                return [running];
            }
            default: {
                return [];
            }
        }
    });
    return { exportRow, status: statuses.join(". "), syncRow };
}
