import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { useEntryUsage } from "@/data/autolog-cap";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { filledPoolFull } from "@/domain/autolog-cap";

import { useOpenPaywall } from "./use-pro-gate";

export interface CapturePool {
    readonly db: Database;
    readonly full: boolean;
    readonly openPaywall: () => void;
}

/** Use the last shared balance plus alerts that have not been acknowledged yet. */
export function useCapturePool(): CapturePool {
    const db = useDatabase();
    const access = useMeta(db, "autologAccess");
    const { usage } = useEntryUsage(db);
    const now = useNow();
    const openPaywall = useOpenPaywall();
    return {
        db,
        full: filledPoolFull(usage, access, now),
        openPaywall: () => openPaywall("captures"),
    };
}
