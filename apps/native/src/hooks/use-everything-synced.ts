import { usePhotosWaiting } from "@/data/use-sync-status";
import type { SyncStatus } from "@/data/use-sync-status";
import type { Database } from "@/db/client";
import { useLedgerAdoption } from "@/lib/ledger-adoption";
import { useSyncPass } from "@/lib/sync-pass";

/** Whether the last pass sent and received everything, photos included, for a ledger that has joined its account. */
export function useEverythingSynced(db: Database, { enabled, pending }: SyncStatus): boolean {
    const { status, unconfirmed } = useLedgerAdoption();
    const { outcome, running } = useSyncPass();
    const caughtUp =
        enabled && pending === 0 && !running && outcome === "synced" && status === "settled" && !unconfirmed;
    const photosWaiting = usePhotosWaiting(db, caughtUp);
    return caughtUp && !photosWaiting;
}
