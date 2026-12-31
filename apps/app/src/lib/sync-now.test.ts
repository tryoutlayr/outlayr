import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { archiveExport } from "@/components/dashboard/settings/data/archive-export";

import { leaveSession } from "./leave-session";
import type { CommitOutcome } from "./ledger-committer";
import { syncNow } from "./sync-now";
import { ConnectionLost, watchSync } from "./sync-status";

const pullRows = vi.hoisted(() => vi.fn<() => Promise<never[]>>());
const download = vi.hoisted(() => vi.fn<(name: string, body: string, type: string) => void>());
vi.mock("@/components/dashboard/settings/data/write", () => ({ download, pullRows }));

type Client = Parameters<typeof watchSync>[0];
type State = ReturnType<Client["connectionState"]>;

const ONLINE: State = {
    connectionCount: 1,
    connectionRetries: 0,
    hasEverConnected: true,
    hasInflightRequests: false,
    inflightActions: 0,
    inflightMutations: 0,
    isWebSocketConnected: true,
    timeOfOldestInflightRequest: null,
};
const OFFLINE = { ...ONLINE, isWebSocketConnected: false };
const LONG_MS = 60_000;

let tell: (state: State) => void = () => undefined;

describe("the runs a person waits on", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        watchSync({
            connectionState: () => ONLINE,
            subscribeToConnectionState: (listener) => {
                tell = listener;
                return () => undefined;
            },
        });
    });
    afterEach(() => {
        archiveExport.clear();
        syncNow.clear();
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    it("saves one archive when Export is pressed again while the first run is still reading", async () => {
        const read = Promise.withResolvers<never[]>();
        pullRows.mockReturnValue(read.promise);
        const runs = [archiveExport.start(), archiveExport.start()];
        read.resolve([]);
        await Promise.all(runs);
        expect(download).toHaveBeenCalledTimes(1);
    });

    it("never saves the archive of a run that already said the connection was lost", async () => {
        const read = Promise.withResolvers<never[]>();
        pullRows.mockReturnValueOnce(read.promise);
        const first = archiveExport.start();
        await vi.advanceTimersByTimeAsync(0);
        tell(OFFLINE);
        await vi.advanceTimersByTimeAsync(LONG_MS);
        expect((await first).error).toBeInstanceOf(ConnectionLost);

        tell(ONLINE);
        read.resolve([]);
        pullRows.mockResolvedValue([]);
        await archiveExport.start();
        expect(download).toHaveBeenCalledTimes(1);
    });

    it("does not call a sync done while its changes are still on their way, or when the server refused one", async () => {
        const sent = Promise.withResolvers<CommitOutcome[]>();
        const resume = vi.fn<() => Promise<CommitOutcome[]>>(() => sent.promise);
        const run = syncNow.start({ resume });
        tell({ ...ONLINE, hasInflightRequests: true });
        const refused = new Error("refused");
        sent.resolve([{ status: "saved" }, { error: refused, retry: () => Promise.race([]), status: "failed" }]);
        await vi.advanceTimersByTimeAsync(LONG_MS);
        expect(syncNow.getState().status).toBe("running");
        void syncNow.start({ resume });
        expect(resume).toHaveBeenCalledTimes(1);

        tell(ONLINE);
        expect((await run).error).toBe(refused);
    });

    it("ends a sync that cannot reach the server instead of waiting for good", async () => {
        const run = syncNow.start({ resume: () => Promise.race([]) });
        tell(OFFLINE);
        await vi.advanceTimersByTimeAsync(LONG_MS);
        expect((await run).error).toBeInstanceOf(ConnectionLost);
    });

    // Last, because a session that is being left stays so until the page loads again.
    it("does not leave the archive on the device of someone who signed out while it was read", async () => {
        const read = Promise.withResolvers<never[]>();
        pullRows.mockReturnValueOnce(read.promise);
        const run = archiveExport.start();
        await vi.advanceTimersByTimeAsync(0);
        leaveSession();
        read.resolve([]);
        expect((await run).status).toBe("failed");
        expect(download).not.toHaveBeenCalled();
    });
});
