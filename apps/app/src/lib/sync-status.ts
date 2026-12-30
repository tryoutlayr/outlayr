import type { ConvexReactClient } from "convex/react";

type ConnectionState = ReturnType<ConvexReactClient["connectionState"]>;

export type SyncStatus = "failed" | "syncing" | "upToDate";

export interface SyncSnapshot {
    lastSuperseded: number;
    lastSyncedAt: number | null;
    peak: number;
    status: SyncStatus;
    waiting: number;
}

export const INITIAL_SYNC: SyncSnapshot = {
    lastSuperseded: 0,
    lastSyncedAt: null,
    peak: 0,
    status: "syncing",
    waiting: 0,
};

function statusOf(state: ConnectionState): SyncStatus {
    if (!state.isWebSocketConnected) {
        return state.hasEverConnected || state.connectionRetries > 0 ? "failed" : "syncing";
    }
    return state.hasInflightRequests ? "syncing" : "upToDate";
}

export function advanceSync(previous: SyncSnapshot, state: ConnectionState, now: number): SyncSnapshot {
    const status = statusOf(state);
    const waiting = state.inflightMutations;
    const stillSynced = status === "upToDate" || previous.status === "upToDate";
    return {
        lastSuperseded: previous.lastSuperseded,
        lastSyncedAt: stillSynced ? now : previous.lastSyncedAt,
        peak: status === "upToDate" ? 0 : Math.max(previous.peak, waiting),
        status,
        waiting,
    };
}

let snapshot = INITIAL_SYNC;
const listeners = new Set<() => void>();

export const readSync = () => snapshot;

export function subscribeSync(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function publish(next: SyncSnapshot) {
    snapshot = next;
    for (const listener of listeners) {
        listener();
    }
}

export function recordSuperseded(lastSuperseded: number) {
    if (snapshot.lastSuperseded !== lastSuperseded) {
        publish({ ...snapshot, lastSuperseded });
    }
}

let connection: ConnectionState | undefined;
let unwatch: (() => void) | undefined;
const held = new Set<() => void>();

function update(state: ConnectionState) {
    connection = state;
    if (state.isWebSocketConnected) {
        release();
    }
    publish(advanceSync(snapshot, { ...state, inflightMutations: state.inflightMutations + held.size }, Date.now()));
}

function release() {
    for (const send of held) {
        send();
    }
    held.clear();
}

/** Null while connected, so a push made as the page closes still goes out in the same tick. */
export function reconnected(): Promise<void> | null {
    if (connection?.isWebSocketConnected !== false) {
        return null;
    }
    const back = new Promise<void>((resolve) => {
        held.add(resolve);
    });
    update(connection);
    return back;
}

/** Keeps watching once the dashboard is left: a push held there still has to wait for the connection. */
export function watchSync(client: Pick<ConvexReactClient, "connectionState" | "subscribeToConnectionState">) {
    unwatch?.();
    update(client.connectionState());
    unwatch = client.subscribeToConnectionState(update);
}
