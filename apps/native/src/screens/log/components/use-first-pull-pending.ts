import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { firstPullPending } from "@/domain/ledger-adoption";
import { useFreeSyncWaiting } from "@/hooks/use-free-sync-sheet-due";
import { useAuthSession } from "@/lib/auth-session";

export function useFirstPullPending(db: Database): boolean {
    const { accountId, gate } = useAuthSession();
    const adoptedAccount = useMeta(db, "ledgerAdoption");
    const syncEnabled = useMeta(db, "syncEnabled");
    const syncedAt = useMeta(db, "syncedAt");
    const waitingForOptIn = useFreeSyncWaiting();
    return firstPullPending({
        adopted: accountId !== null && adoptedAccount === accountId,
        restoring: gate === "restoring",
        signedIn: gate === "signed-in",
        syncEnabled,
        syncedAt,
        waitingForOptIn,
    });
}
