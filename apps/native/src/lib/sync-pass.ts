import { useSyncExternalStore } from "react";

import type { SyncLimit } from "@/domain/sync-limit";

interface SyncPass {
    /** Passes that ended since launch, so a watcher can tell a new outcome from one before it. */
    readonly ended: number;
    /** The free cap that kept rows here in the last one. */
    readonly held: SyncLimit | null;
    /** How the last one ended; "partial" sent or received only some of it. */
    readonly outcome: "failed" | "held" | "partial" | "synced" | null;
    readonly running: boolean;
}

let current: SyncPass = { ended: 0, held: null, outcome: null, running: false };
const listeners = new Set<() => void>();

function publish(next: SyncPass): void {
    current = next;
    for (const listener of listeners) {
        listener();
    }
}

export const syncPassStarted = () => publish({ ...current, running: true });

export const syncPassEnded = (last: Pick<SyncPass, "held" | "outcome">) =>
    publish({ ...last, ended: current.ended + 1, running: false });

export const syncPass = () => current;

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** What the sync engine is doing, and how its last pass went. */
export const useSyncPass = () => useSyncExternalStore(subscribe, syncPass, syncPass);
