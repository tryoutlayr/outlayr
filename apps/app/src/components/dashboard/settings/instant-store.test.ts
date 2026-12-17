import { describe, expect, it, vi } from "vite-plus/test";

import { instantStore } from "./instant-store";

describe("overlapping instant settings", () => {
    it("starts each choice immediately and ignores an older refusal even after the newer save", async () => {
        const saves = instantStore();
        const first = Promise.withResolvers<boolean>();
        const second = Promise.withResolvers<boolean>();
        const failed = vi.fn();
        const writes: string[] = [];
        const choose = (value: string, pending: Promise<boolean>) =>
            saves.choose(
                "week",
                "0",
                value,
                () => {
                    writes.push(value);
                    return pending;
                },
                failed
            );
        const earlier = choose("1", first.promise);
        const later = choose("2", second.promise);
        expect(writes).toStrictEqual(["1", "2"]);
        expect(saves.get("week")?.override).toBe("2");
        second.resolve(true);
        await later;
        first.resolve(false);
        await earlier;
        expect(saves.get("week")).toMatchObject({ confirmed: "2", override: null, status: "saved" });
        expect(failed).not.toHaveBeenCalled();
    });

    it.each([true, false])("rolls back only the last refusal when the previous write saved = %s", async (saved) => {
        const saves = instantStore();
        const second = Promise.withResolvers<boolean>();
        const failed = vi.fn();
        const earlier = saves.choose("week", "0", "1", () => Promise.resolve(saved), failed);
        const later = saves.choose("week", "1", "2", () => second.promise, failed);
        await earlier;
        expect(saves.get("week")?.override).toBe("2");
        expect(failed).not.toHaveBeenCalled();
        second.resolve(false);
        await later;
        expect(saves.get("week")).toMatchObject({ override: saved ? "1" : "0", status: "restored" });
        expect(failed).toHaveBeenCalledWith(expect.any(Function));
    });
});
