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

let forgotten = false;
let current: SyncPass = { ended: 0, held: null, outcome: null, running: false };
const listeners = new Set<() => void>();

function publish(next: SyncPass): void {
    current = next;
    for (const listener of listeners) {
        listener();
    }
}

export const syncPassStarted = () => {
    forgotten = false;
    publish({ ...current, running: true });
};

export const syncPassEnded = (last: Pick<SyncPass, "held" | "outcome">) =>
    publish({ ...(forgotten ? { held: null, outcome: null } : last), ended: current.ended + 1, running: false });

/**
 * For when sync goes off. Turning it on queues the whole ledger, and until that is counted an old "synced" would read
 * as up to date. A pass still running is from before too.
 */
export const syncPassForgotten = () => {
    forgotten = current.running;
    publish({ ...current, held: null, outcome: null });
};

export const syncPass = () => current;

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** What the sync engine is doing, and how its last pass went. */
export const useSyncPass = () => useSyncExternalStore(subscribe, syncPass, syncPass);
