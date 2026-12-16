import { describe, expect, it } from "vite-plus/test";

import { sentenceParts } from "./sentence";

describe("sentenceParts", () => {
    it("keeps the translation's own slot order", () => {
        expect(sentenceParts("{{account}}からの{{category}}の支出")).toStrictEqual([
            { kind: "slot", slot: "account" },
            { kind: "text", text: "からの" },
            { kind: "slot", slot: "category" },
            { kind: "text", text: "の支出" },
        ]);
    });

    it("drops empty literal parts and keeps repeated slots", () => {
        expect(sentenceParts("{{category}} expense from {{account}}")).toStrictEqual([
            { kind: "slot", slot: "category" },
            { kind: "text", text: " expense from " },
            { kind: "slot", slot: "account" },
        ]);
        expect(sentenceParts("{{a}} and {{a}}")).toStrictEqual([
            { kind: "slot", slot: "a" },
            { kind: "text", text: " and " },
            { kind: "slot", slot: "a" },
        ]);
    });
});
