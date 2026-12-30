import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

const disk = vi.hoisted(() => new Map<string, "logo" | "miss">());

vi.mock("@/lib/logo-cache", () => ({
    cachedLogoUri: (key: string) => (disk.get(key) === "logo" ? `file:///${key}` : null),
    logoCacheKey: (_name: string, domain: string) => domain,
    readCachedLogo: (key: string) => Effect.sync(() => ({ bytes: new Uint8Array(), kind: disk.get(key) ?? "unknown" })),
    staleLogo: () => null,
    writeCachedLogo: (key: string, bytes: Uint8Array | null) => disk.set(key, bytes === null ? "miss" : "logo"),
}));

import { appRuntime } from "@/lib/runtime";

import { fetchedLogosAtom, logoDomainsKey } from "./merchant-logos";

type Network = "back" | "offline" | "slow";

const phone = { asked: [] as string[], atOnce: 0, network: "back" as Network, peak: 0 };

const LOGO = new Uint8Array(900).fill(0x42);
LOGO.set([0x89, 0x50, 0x4e, 0x47], 0);

function answer(url: string, signal: AbortSignal | null | undefined): Promise<Response> {
    if (phone.network === "offline") {
        return Promise.reject(new Error("offline"));
    }
    if (phone.network === "slow") {
        return new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
    }
    return Promise.resolve(
        url.endsWith("none.example")
            ? new Response(null, { status: 404 })
            : new Response(LOGO, { headers: { "content-type": "image/png" }, status: 200 })
    );
}

const http = FetchHttpClient.layer.pipe(
    Layer.provide(
        Layer.succeed(FetchHttpClient.Fetch, async (input, init) => {
            const url = String(input);
            phone.asked.push(url);
            phone.atOnce += 1;
            phone.peak = Math.max(phone.peak, phone.atOnce);
            try {
                return await answer(url, init?.signal);
            } finally {
                phone.atOnce -= 1;
            }
        })
    )
);

function open(...lists: string[][]) {
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, http]] });
    const atoms = lists.map((domains) => fetchedLogosAtom(logoDomainsKey(domains)));
    const closers = atoms.map((atom) => registry.mount(atom));
    return {
        close: () => {
            for (const close of closers) {
                close();
            }
        },
        logos: () =>
            atoms.flatMap((atom) => {
                const result = registry.get(atom);
                return AsyncResult.isSuccess(result) ? [...result.value.values()].filter((uri) => uri !== null) : [];
            }),
    };
}

const stores = (count: number, name = "store") =>
    Array.from({ length: count }, (_, index) => `${name}${index}.example`);

beforeEach(() => {
    vi.useFakeTimers();
    disk.clear();
    Object.assign(phone, { asked: [], atOnce: 0, network: "back", peak: 0 });
});

afterEach(() => {
    vi.useRealTimers();
});

test.each(["offline", "slow"] as const)(
    "shows the logo when the network comes back after it was %s",
    async (network) => {
        phone.network = network;
        const screen = open(["shop.example"]);
        await vi.advanceTimersByTimeAsync(12_500);
        expect(screen.logos()).toStrictEqual([]);

        phone.network = "back";
        await vi.advanceTimersByTimeAsync(60_000);
        expect(screen.logos()).toStrictEqual(["file:///shop.example"]);
        screen.close();
    }
);

test("asks once for a site known to have no logo", async () => {
    const screen = open(["none.example"]);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(phone.asked).toHaveLength(1);
    screen.close();
});

test("a long list without signal asks a few stores each time, then stops", async () => {
    phone.network = "offline";
    const screen = open(stores(100));
    await vi.advanceTimersByTimeAsync(1000);
    expect(phone.asked).toHaveLength(100);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(phone.asked.length).toBeLessThanOrEqual(121);
    screen.close();
});

test("a long list gets every logo when the signal returns, four requests at once across the lists on screen", async () => {
    phone.network = "offline";
    const screen = open(stores(60), stores(60, "other"));
    await vi.advanceTimersByTimeAsync(5000);
    Object.assign(phone, { network: "back", peak: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(screen.logos()).toHaveLength(120);
    expect(phone.peak).toBeLessThanOrEqual(4);
    screen.close();
});

test("stops asking when the screen closes", async () => {
    phone.network = "offline";
    const screen = open(["shop.example"]);
    await vi.advanceTimersByTimeAsync(1000);
    screen.close();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(phone.asked).toHaveLength(1);
});
