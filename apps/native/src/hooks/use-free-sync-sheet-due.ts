import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { freeSyncSheetDue, freeSyncWaiting, saidYesToFreeSync } from "@/domain/free-sync";
import { useProConfirmed, useProLocked } from "@/hooks/use-pro-locked";
import { useRegionCode } from "@/hooks/use-region-code";
import { useAuthSession } from "@/lib/auth-session";

function useFreeSyncProbe() {
    const db = useDatabase();
    const { accountId } = useAuthSession();
    const confirmedFree = useProLocked();
    const regionCode = useRegionCode();
    const adoptedAccount = useMeta(db, "ledgerAdoption");
    const optedIn = saidYesToFreeSync(useMeta(db, "freeSyncOptIn"), { accountId, adoptedAccount });
    // A device that already syncs chose it, so it is never asked; only a free account with sync off waits.
    const syncEnabled = useMeta(db, "syncEnabled");
    return { accountId, confirmedFree, optedIn, regionCode, syncEnabled };
}

export function useFreeSyncWaiting(): boolean {
    return freeSyncWaiting(useFreeSyncProbe());
}

/** The same free-sync ask every sheet guard reads, so a second sheet never talks over it. */
export function useFreeSyncSheetDue(): boolean {
    const acknowledged = useMeta(useDatabase(), "freeSyncSheetSeen");
    return freeSyncSheetDue({ ...useFreeSyncProbe(), acknowledged });
}

/** Sync may be off only because this account never said yes. Until the store answers Pro, it could be a free one. */
export function useMayAwaitFreeSync(): boolean {
    return freeSyncWaiting({ ...useFreeSyncProbe(), confirmedFree: !useProConfirmed() });
}
