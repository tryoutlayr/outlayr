import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { syncNow } from "@/lib/sync-now";

/** What the Sync now buttons do. The Sync page shows a run that fails in its own status. */
export function useSendNow() {
    const committer = useLedgerCommitter();
    const { sent } = useIntlayer("dashboard-sync");
    return async () => {
        if (syncNow.getState().status === "running") {
            return;
        }
        const { status } = await syncNow.start(committer);
        if (status === "done") {
            toast(sent.value);
        }
    };
}
