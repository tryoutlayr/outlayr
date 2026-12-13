import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { expect, test, vi } from "vite-plus/test";

import { shareImage } from "./calculator-image";

const cache = vi.hoisted(() => new Map<string, number>());

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("@/domain/day-card", () => ({ CARD_PAPER: "white" }));
vi.mock("@/domain/ids", () => ({ newId: () => "example" }));
vi.mock("@shopify/react-native-skia", () => ({
    ImageFormat: { PNG: 1 },
    Skia: {
        Color: () => 0,
        Surface: {
            MakeOffscreen: () => ({
                flush() {},
                getCanvas: () => ({ clear() {}, scale() {} }),
                makeImageSnapshot: () => ({ encodeToBytes: () => new Uint8Array([1]) }),
            }),
        },
    },
}));
vi.mock("./data-transfer", () => ({
    shareFile: (_bytes: Uint8Array, name: string) =>
        Clock.currentTimeMillis.pipe(Effect.map((now) => cache.set(name, now))),
}));
vi.mock("expo-file-system", () => {
    class File {
        name: string;
        constructor(_directory: unknown, name: string) {
            this.name = name;
        }
        get exists() {
            return cache.has(this.name);
        }
        get modificationTime() {
            return cache.get(this.name);
        }
        delete() {
            cache.delete(this.name);
        }
    }
    return { File, Paths: { cache: { list: () => [...cache.keys()].map((name) => new File(null, name)) } } };
});

test("Android can read the payment PNG after the chooser closes and cleanup spares unrelated images", async () => {
    vi.useFakeTimers();
    try {
        cache.set("outlayr-day.png", Date.now());
        await shareImage({ texts: [] }, "Share");
        vi.advanceTimersByTime(60_000);
        expect(cache.size).toBe(2);
        vi.advanceTimersByTime(15 * 60_000);
        expect([...cache.keys()]).toStrictEqual(["outlayr-day.png"]);
    } finally {
        vi.useRealTimers();
        cache.clear();
    }
});
