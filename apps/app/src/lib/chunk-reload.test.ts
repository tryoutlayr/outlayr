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
    const fail = () => events.dispatchEvent(new Event("vite:preloadError"));
    return { fail, finishPreload: () => finishPreload(), page, router };
}

describe("guardChunkLoads", () => {
    it("reloads once per build, so a chunk the new build also lacks cannot loop", () => {
        const { fail, page } = setup();
        fail();
        fail();
        expect(page.reloads).toBe(1);
        page.build = "/assets/index-b.js";
        fail();
        expect(page.reloads).toBe(2);
    });

    it("keeps its one reload for when the connection is back", () => {
        const { fail, page } = setup();
        page.online = false;
        fail();
        expect(page.reloads).toBe(0);
        page.online = true;
        fail();
        expect(page.reloads).toBe(1);
    });

    it("ignores a failed intent preload but not a navigation that needs the chunk", async () => {
        const { fail, finishPreload, page, router } = setup();
        const preload = router.preloadRoute(undefined as never);
        fail();
        expect(page.reloads).toBe(0);
        router.state.isLoading = true;
        fail();
        expect(page.reloads).toBe(1);
        finishPreload();
        await preload;
    });

    it("ignores a failed warm-up outside the router", async () => {
        const { fail, page } = setup();
        let rejectWarm = (_error: Error) => {};
        const warm = new Promise<undefined>((_resolve, reject) => {
            rejectWarm = reject;
        });
        warmChunk(() => warm);
        fail();
        rejectWarm(new Error("chunk gone"));
        await warm.catch(() => undefined);
        await Promise.resolve();
        expect(page.reloads).toBe(0);
        fail();
        expect(page.reloads).toBe(1);
    });

    it("reloads for a failed load once no preload is in flight", async () => {
        const { fail, finishPreload, page, router } = setup();
        const preload = router.preloadRoute(undefined as never);
        finishPreload();
        await preload;
        fail();
        expect(page.reloads).toBe(1);
    });
});
