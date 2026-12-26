import type { APIContext } from "astro";
import { describe, expect, it } from "vite-plus/test";

import { cacheContent, cmsRequest, neverStale, skipCache } from "./cms-request";

type CacheInput = Parameters<APIContext["cache"]["set"]>[0];

function render(page: () => void) {
    const written: { last: { swr?: number } | null } = { last: null };
    const cache = {
        enabled: true,
        // Like Astro's cache, the last write wins, and any write after set(false) turns caching back on.
        set: (input: CacheInput) => {
            written.last = input === false ? null : { ...written.last, ...input };
        },
    };
    const request = new Request("https://tryoutlayr.com/es/tools/dolar-bcv-hoy");
    const context = { cache, request, url: new URL(request.url) };
    cmsRequest.run({ context, paths: new Map(), rendered: false }, page);
    return written.last;
}

describe("a page showing today's exchange rate", () => {
    it("is never served stale, whichever content loads after the rate", () => {
        const kept = render(() => {
            cacheContent({ tags: ["guides"] });
            neverStale();
            cacheContent({ tags: ["compare"] });
        });
        expect(kept?.swr).toBe(0);
    });

    it("stays uncached when its feed failed", () => {
        const kept = render(() => {
            skipCache();
            neverStale();
            cacheContent({ tags: ["guides"] });
        });
        expect(kept).toBeNull();
    });
});
