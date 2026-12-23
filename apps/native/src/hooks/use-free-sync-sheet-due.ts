import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { freeSyncSheetDue } from "@/domain/free-sync";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useRegionCode } from "@/hooks/use-region-code";
import { useAuthSession } from "@/lib/auth-session";

/** The same free-sync ask every sheet guard reads, so a second sheet never talks over it. */
export function useFreeSyncSheetDue(): boolean {
    const db = useDatabase();
    const { accountId } = useAuthSession();
    const confirmedFree = useProLocked();
    const regionCode = useRegionCode();
    const optedIn = useMeta(db, "freeSyncOptIn");
    const seen = useMeta(db, "freeSyncSheetSeen");
    // A device that already syncs chose it, so it is never asked; only a free account with sync off waits.
    const syncEnabled = useMeta(db, "syncEnabled");
    return freeSyncSheetDue({ accountId, acknowledged: seen, confirmedFree, optedIn, regionCode, syncEnabled });
}
