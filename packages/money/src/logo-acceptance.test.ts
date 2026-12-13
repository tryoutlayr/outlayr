import { describe, expect, it } from "vite-plus/test";

import { fingerprint, isRealLogo } from "./logo-acceptance";
import { PLACEHOLDER_BYTES } from "./logo-placeholder.fixture";

function padded(signature: number[], length: number, fill = 0x42): Uint8Array {
    const bytes = new Uint8Array(length).fill(fill);
    bytes.set(signature, 0);
    return bytes;
}

const PNG_1KB = padded([0x89, 0x50, 0x4e, 0x47], 1024);
const HTML = new TextEncoder().encode(`<!doctype html><html><body>${"nope ".repeat(200)}</body></html>`);

describe("isRealLogo", () => {
    it("accepts a real png", () => {
        expect(isRealLogo(200, "image/png", PNG_1KB)).toStrictEqual({ ok: true });
    });

    it("accepts a webp, whose signature is split across two offsets", () => {
        const bytes = padded([0x52, 0x49, 0x46, 0x46], 2048);
        bytes.set([0x57, 0x45, 0x42, 0x50], 8);
        expect(isRealLogo(200, "image/webp", bytes)).toStrictEqual({ ok: true });
    });

    it("rejects html even when it is served as an image", () => {
        expect(isRealLogo(200, "image/png", HTML)).toStrictEqual({
            ok: false,
            reason: "not-an-image",
        });
    });

    it("accepts a multi-resolution icon", () => {
        expect(isRealLogo(200, "image/png", padded([0x89, 0x50, 0x4e, 0x47], 300_000))).toStrictEqual({ ok: true });
    });

    it("rejects an oversized payload", () => {
        expect(isRealLogo(200, "image/png", padded([0x89, 0x50, 0x4e, 0x47], 600_000))).toStrictEqual({
            ok: false,
            reason: "too-large",
        });
    });

    it("rejects the real placeholder even when it arrives as a 200", () => {
        expect(PLACEHOLDER_BYTES).toHaveLength(726);
        expect(fingerprint(PLACEHOLDER_BYTES)).toBe("726:1468888882");
        expect(isRealLogo(200, "image/png", PLACEHOLDER_BYTES)).toStrictEqual({
            ok: false,
            reason: "placeholder",
        });
    });
});
