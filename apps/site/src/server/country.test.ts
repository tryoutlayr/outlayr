import { afterEach, expect, test, vi } from "vite-plus/test";

import { visitorCountry } from "./country";

afterEach(() => {
    vi.useRealTimers();
});

function cachedFor(now: string) {
    vi.useFakeTimers({ now: new Date(now) });
    const set = vi.fn<Parameters<typeof visitorCountry>[0]["cache"]["set"]>();
    visitorCountry({
        cache: { enabled: true, invalidate: vi.fn<() => Promise<void>>(), options: {}, set, tags: [] },
        request: new Request("https://tryoutlayr.com/", { headers: { "x-visitor-country": "DE" } }),
        response: new Response(),
    });
    return set.mock.lastCall?.[0];
}

test("a page that counts this month's changes is never served stale in the next one", () => {
    expect(cachedFor("2026-12-26T12:00:00Z")).toMatchObject({ maxAge: 600, swr: 86_400 });
    expect(cachedFor("2026-12-31T22:00:00Z")).toMatchObject({ maxAge: 600, swr: 6600 });
    expect(cachedFor("2026-12-31T23:55:00Z")).toMatchObject({ maxAge: 600, swr: 0 });
});
