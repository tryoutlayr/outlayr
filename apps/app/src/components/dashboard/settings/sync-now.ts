import { useIntlayer } from "react-intlayer";

import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { toast } from "@/components/ui/toast";
import { syncNow } from "@/lib/sync-now";

/** What the Sync now buttons do. The Sync page tells a lost connection itself, but not what the server refused. */
export function useSendNow() {
    const committer = useLedgerCommitter();
    const { sent, syncFailed } = useIntlayer("dashboard-sync");
    return async () => {
        if (syncNow.getState().status === "running") {
            return;
        }
        const { error } = await syncNow.start(committer);
        if (error) {
            toast.error(syncFailed.value);
        } else {
            toast(sent.value);
        }
    };
}
