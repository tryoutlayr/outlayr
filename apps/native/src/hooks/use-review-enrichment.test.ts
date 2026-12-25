// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, test, vi } from "vite-plus/test";

import type { ImportEntry } from "@/data/transfer-core";
import type { FetchedLogos } from "@/state/merchant-logos";

import { useReviewEnrichment } from "./use-review-enrichment";

const disk = new Map<string, string>();
let fetched = AsyncResult.success<FetchedLogos>(new Map());

vi.mock("@effect/atom-react/Hooks", () => ({ useAtomValue: () => fetched }));
vi.mock("@/state/merchant-logos", () => ({
    fetchedLogosAtom: (key: string) => key,
    logoDomainsKey: (domains: string[]) => domains.join("\n"),
    NO_FETCHED_LOGOS: new Map(),
}));
vi.mock("@/lib/logo-cache", () => ({
    cachedLogoUri: (key: string) => disk.get(key) ?? null,
    logoCacheKey: (domain: string) => domain,
}));

test("updates repeated review rows after a failed fetch, a disk refresh and eviction without replacing the entries", () => {
    const entries: ImportEntry[] = ["Netflix", "Spotify", "NETFLIX"].map((note, row) => ({
        amount: 10,
        categoryId: "food",
        currency: null,
        date: new Date(2026, 6, 28),
        income: false,
        note,
        row,
    }));
    const { result, rerender } = renderHook(() => useReviewEnrichment(entries));
    const logos = () => entries.map((_, index) => result.current.get(index)?.logoUri);

    fetched = AsyncResult.success(new Map([["netflix.com", null]]));
    rerender();
    expect(logos()).toStrictEqual([null, null, null]);

    fetched = AsyncResult.success(new Map([["netflix.com", "file:///first"]]));
    rerender();
    expect(logos()).toStrictEqual(["file:///first", null, "file:///first"]);

    disk.set("netflix.com", "file:///fresh");
    rerender();
    expect(logos()).toStrictEqual(["file:///fresh", null, "file:///fresh"]);

    disk.clear();
    rerender();
    expect(logos()).toStrictEqual(["file:///first", null, "file:///first"]);
});
