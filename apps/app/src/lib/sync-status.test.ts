import { expect, test } from "vite-plus/test";

import { advanceSync, INITIAL_SYNC, readSync, recordSuperseded, watchSync } from "./sync-status";

const state = (over: Partial<Parameters<typeof advanceSync>[1]>) =>
    ({
        connectionRetries: 0,
        hasEverConnected: true,
        hasInflightRequests: false,
        inflightMutations: 0,
        isWebSocketConnected: true,
        ...over,
    }) as Parameters<typeof advanceSync>[1];

test("losing the socket keeps the moment it last was in sync", () => {
    const synced = advanceSync(INITIAL_SYNC, state({}), 100);
    const dropped = advanceSync(synced, state({ isWebSocketConnected: false }), 200);
    const later = advanceSync(dropped, state({ isWebSocketConnected: false }), 900);
    expect(later).toMatchObject({ lastSyncedAt: 200, status: "failed" });
});

test("a first connection that keeps failing is not reported as syncing", () => {
    const retrying = state({ connectionRetries: 2, hasEverConnected: false, isWebSocketConnected: false });
    expect(advanceSync(INITIAL_SYNC, retrying, 100)).toMatchObject({ lastSyncedAt: null, status: "failed" });
});

test("reconnecting the watcher keeps the last push result and offline sync time", () => {
    const client = {
        connectionState: () => state({ isWebSocketConnected: false }),
        subscribeToConnectionState: () => () => undefined,
    };
    const stop = watchSync({ ...client, connectionState: () => state({}) });
    recordSuperseded(2);
    stop();
    const offline = watchSync(client);
    const { lastSyncedAt } = readSync();
    offline();
    const again = watchSync(client);
    expect(lastSyncedAt).not.toBeNull();
    expect(readSync()).toMatchObject({ lastSuperseded: 2, lastSyncedAt });
    again();
    recordSuperseded(0);
});
