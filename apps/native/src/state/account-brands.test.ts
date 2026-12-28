import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

type Outcome = "failed" | "logo" | "miss";

const phone = vi.hoisted(() => ({ asked: 0, cached: "unknown", outcomes: [] as Outcome[] }));

vi.mock("@/lib/company-brand", () => ({ findCompanyBrand: vi.fn() }));
vi.mock("@/lib/logo-cache", () => ({
    cachedLogoUri: () => (phone.cached === "logo" ? "file:///logo" : null),
    logoCacheKey: (name: string) => name,
    readCachedLogo: () => Effect.sync(() => ({ kind: phone.cached })),
    staleLogo: () => null,
}));
vi.mock("@/lib/logo-fetch", () => ({
    fetchMerchantImage: () =>
        Effect.suspend(() => {
            phone.asked += 1;
            const outcome = phone.outcomes.shift() ?? "failed";
            if (outcome === "failed") {
                return Effect.fail("timeout");
            }
            phone.cached = outcome;
            return Effect.void;
        }),
}));

import { appRuntime } from "@/lib/runtime";

import { brandPicturesAtom } from "./account-brands";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

async function pictureOf(domain: string, outcomes: Outcome[]) {
    Object.assign(phone, { asked: 0, cached: "unknown", outcomes });
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    const atom = brandPicturesAtom(domain);
    registry.mount(atom);
    await vi.advanceTimersByTimeAsync(1000);
    const first = registry.get(atom).get(domain);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const last = registry.get(atom).get(domain);
    registry.dispose();
    return { asked: phone.asked, first, last };
}

test("asks again for a logo that failed to download, a few times, and never for one known not to exist", async () => {
    // Undefined while it is still trying.
    await expect(pictureOf("slow.example", ["failed", "failed", "logo"])).resolves.toStrictEqual({
        asked: 3,
        first: undefined,
        last: "file:///logo",
    });
    await expect(pictureOf("down.example", [])).resolves.toStrictEqual({ asked: 4, first: undefined, last: null });
    await expect(pictureOf("none.example", ["miss"])).resolves.toStrictEqual({ asked: 1, first: null, last: null });
});
