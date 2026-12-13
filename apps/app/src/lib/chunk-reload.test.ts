import { describe, expect, it } from "vite-plus/test";

import { guardChunkLoads, warmChunk } from "./chunk-reload";

function setup() {
    const values = new Map<string, string>();
    const storage = {
        getItem: (key: string) => values.get(key),
        setItem: (key: string, value: string) => {
            values.set(key, value);
        },
    };
    const page = { build: "/assets/index-a.js", online: true, reloads: 0 };
    const events = new EventTarget();
    let finishPreload = () => {};
    const router = {
        preloadRoute: (_options: never) =>
            new Promise<undefined>((resolve) => {
                finishPreload = () => resolve(undefined);
            }),
        state: { isLoading: false },
    };
    guardChunkLoads(router, {
        build: () => page.build,
        events,
        online: () => page.online,
        reload: () => {
            page.reloads += 1;
        },
        storage: () => storage,
    });
    // Like Vite: the event carries the import's error, the import rejects with it, and the guard decides a task later.
    const fail = async (error = new Error("chunk gone"), reject?: (error: Error) => void) => {
        events.dispatchEvent(Object.assign(new Event("vite:preloadError"), { payload: error }));
        reject?.(error);
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
    };
    return { fail, finishPreload: () => finishPreload(), page, router };
}

describe("guardChunkLoads", () => {
    it("reloads once per build, so a chunk the new build also lacks cannot loop", async () => {
        const { fail, page } = setup();
        await fail();
        await fail();
        expect(page.reloads).toBe(1);
        page.build = "/assets/index-b.js";
        await fail();
        expect(page.reloads).toBe(2);
    });

    it("keeps its one reload for when the connection is back", async () => {
        const { fail, page } = setup();
        page.online = false;
        await fail();
        expect(page.reloads).toBe(0);
        page.online = true;
        await fail();
        expect(page.reloads).toBe(1);
    });

    it("ignores a failed intent preload but not a navigation that needs the chunk", async () => {
        const { fail, finishPreload, page, router } = setup();
        const preload = router.preloadRoute(undefined as never);
        await fail();
        expect(page.reloads).toBe(0);
        router.state.isLoading = true;
        await fail();
        expect(page.reloads).toBe(1);
        finishPreload();
        await preload;
    });

    it("ignores a failed warm-up but not the load that needs the same chunk at the same time", async () => {
        const { fail, page } = setup();
        let rejectWarm = (_error: Error) => {};
        warmChunk(
            () =>
                new Promise<undefined>((_resolve, reject) => {
                    rejectWarm = reject;
                })
        );
        await fail(new Error("chunk gone"), rejectWarm);
        expect(page.reloads).toBe(0);
        await fail();
        expect(page.reloads).toBe(1);
    });

    it("lets a later load reload when it fails with the warm-up's error", async () => {
        const { fail, page } = setup();
        const shared = new Error("module threw while evaluating");
        warmChunk(() => Promise.reject(shared));
        await fail(shared);
        expect(page.reloads).toBe(0);
        await fail(shared);
        expect(page.reloads).toBe(1);
    });

    it("reloads for a failed load once no preload is in flight", async () => {
        const { fail, finishPreload, page, router } = setup();
        const preload = router.preloadRoute(undefined as never);
        finishPreload();
        await preload;
        await fail();
        expect(page.reloads).toBe(1);
    });
});
