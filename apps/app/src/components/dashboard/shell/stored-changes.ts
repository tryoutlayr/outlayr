import { useMatch } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { ledgerCommitter } from "@/lib/ledger-committer";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";
import type { SyncSnapshot } from "@/lib/sync-status";

/** The raw committer, not useLedgerCommitter: the route's pending screen has no dashboard or flows context yet. */
export function useStoredChanges() {
    const committer = ledgerCommitter(
        useLedgerDb(),
        useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId })
    );
    const refused = useSyncExternalStore(
        committer.subscribe,
        () => committer.refused().length,
        () => 0
    );
    return { committer, refused };
}

/** The connection's word on sync, unless stored changes were refused: up to date would hide them. */
export function useSync(): SyncSnapshot & { refused: number } {
    const sync = useSyncExternalStore(subscribeSync, readSync, () => INITIAL_SYNC);
    const { refused } = useStoredChanges();
    return refused > 0 ? { ...sync, refused, status: "failed", waiting: sync.waiting + refused } : { ...sync, refused };
}
