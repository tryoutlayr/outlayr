import { count, isNotNull, or } from "drizzle-orm";

import { useRevenueCat } from "@/contexts/revenuecat-context";
import type { Database } from "@/db/client";
import { outbox } from "@/db/schema";
import type { SyncLimit } from "@/domain/sync-limit";

import { useMeta } from "./app-meta";
import { useLiveQuery, useLiveRead } from "./live-query";
import { PHOTO_TABLES } from "./photo-store-core";
import { needsUpload, photoNameFromKey } from "./photo-sync-core";

export interface SyncStatus {
    /** The device-local switch, which outlives any entitlement. */
    enabled: boolean;
    /** The free-plan cap that refused the last batch, until a push lands again or the store says Pro. */
    heldByLimit: SyncLimit | null;
    pending: number;
    signedOut: boolean;
    syncedAt: Date | null;
}

/**
 * Signed out and a batch the free plan refused are the failures shown; any other stall shows as a pending count that
 * stops falling.
 */
export function useSyncStatus(db: Database): SyncStatus {
    const pendingRows = useLiveQuery(outbox, () => db.select({ total: count() }).from(outbox));
    const enabled = useMeta(db, "syncEnabled");
    const held = useMeta(db, "syncHeldByLimit");
    // The hold clears only after the server hears about a purchase, which lags the store by a round trip.
    const heldByLimit = useRevenueCat().kind === "pro" ? null : held;
    const signedOut = useMeta(db, "syncSignedOut");
    const syncedAt = useMeta(db, "syncedAt");

    return {
        enabled,
        heldByLimit,
        pending: pendingRows[0]?.total ?? 0,
        signedOut,
        syncedAt: syncedAt === null ? null : new Date(syncedAt),
    };
}

interface PhotoColumns {
    imageKey: string | null;
    imageUri: string | null;
}

/**
 * Whether a photo still has to go up or come down. Photos travel apart from the queue `pending` counts. `asked` is off
 * while the answer would change nothing, since this reads every row with a photo after each write.
 */
export function usePhotosWaiting(db: Database, asked: boolean): boolean {
    return useLiveRead(
        PHOTO_TABLES.map(({ table }) => table),
        () =>
            asked &&
            PHOTO_TABLES.some(({ imageKey, imageUri, table }) => {
                // SAFETY: a runtime table choice erases the row type; both columns are text in every photo table.
                const rows = db
                    .select({ imageKey, imageUri })
                    .from(table)
                    .where(or(isNotNull(imageUri), isNotNull(imageKey)))
                    .all() as PhotoColumns[];
                return rows.some((row) =>
                    row.imageUri === null
                        ? row.imageKey !== null && photoNameFromKey(row.imageKey) !== null
                        : needsUpload(row.imageUri, row.imageKey)
                );
            }),
        [db, asked]
    );
}
