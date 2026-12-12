import { describe, expect, it } from "vite-plus/test";

import { isBelowVersion } from "./app-version";

describe("isBelowVersion", () => {
    it("compares numerically, so 1.9.0 is below 1.26.0", () => {
        expect(isBelowVersion("1.9.0", "1.26.0")).toBe(true);
    });

    it("is not below the same version", () => {
        expect(isBelowVersion("1.26.0", "1.26.0")).toBe(false);
    });

    it("is not below an older minimum", () => {
        expect(isBelowVersion("2.0.0", "1.30.0")).toBe(false);
    });

    it("is below on a patch bump", () => {
        expect(isBelowVersion("1.26.1", "1.26.2")).toBe(true);
    });

    it("fails open on a malformed version", () => {
        expect(isBelowVersion("1.26", "1.26.2")).toBe(false);
        expect(isBelowVersion("", "1.26.2")).toBe(false);
        expect(isBelowVersion("abc", "1.26.2")).toBe(false);
        expect(isBelowVersion("1.26.2", "1.26")).toBe(false);
        expect(isBelowVersion("1.26.2", "")).toBe(false);
        expect(isBelowVersion("1.26.2", "abc")).toBe(false);
    });
});
