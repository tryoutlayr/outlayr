import { expect, test, vi } from "vite-plus/test";

import { sendRows } from "./ledger-write";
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
    watchSync({ ...client, connectionState: () => state({}) });
    recordSuperseded(2);
    watchSync(client);
    const { lastSyncedAt } = readSync();
    watchSync(client);
    expect(lastSyncedAt).not.toBeNull();
    expect(readSync()).toMatchObject({ lastSuperseded: 2, lastSyncedAt });
    recordSuperseded(0);
});

test("a push made offline tells the time it went out, not the time it was made", async () => {
    vi.useFakeTimers({ now: 1000 });
    let hear: (next: ReturnType<typeof state>) => void = () => undefined;
    watchSync({
        connectionState: () => state({ isWebSocketConnected: false }),
        subscribeToConnectionState: (listener) => {
            hear = listener;
            return () => undefined;
        },
    });
    const mutation = vi.fn(() => Promise.resolve({ accepted: 0, nextSeq: 1, skipped: 0, superseded: 0 }));
    const sent = sendRows({ mutation }, { deviceId: "web-1", rows: [] });
    expect(readSync().waiting).toBe(1);
    vi.setSystemTime(3_600_000);
    hear(state({}));
    await sent;
    expect(mutation).toHaveBeenCalledWith(expect.anything(), { deviceId: "web-1", rows: [], sentAt: 3_600_000 });
    expect(readSync().waiting).toBe(0);
    vi.useRealTimers();
});
