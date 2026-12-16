import { ConvexError } from "convex/values";
import { describe, expect, it } from "vite-plus/test";

import { errorCode, errorRef, failureOf, shieldError } from "./error-ref";

describe("errorRef", () => {
    it("sends only the ref when a server error is shielded, and the client shows the same ref", () => {
        const raw = new TypeError("secret detail");
        const hydrated = new Error(shieldError(raw).message);

        expect(hydrated.message).not.toContain("secret");
        expect(errorRef(hydrated)).toBe(errorRef(raw));
    });

    it("keeps a shielded timeout a timeout", () => {
        const raw = new Error("Request timed out after 10s");
        const hydrated = new Error(shieldError(raw).message);

        expect(failureOf(hydrated)).toBe("timeout");
        expect(errorRef(hydrated)).toBe(errorRef(raw));
    });
});

describe("recovery errors", () => {
    it("keeps a retry delay in milliseconds even when the number looks like an HTTP timeout", () => {
        const error = new ConvexError({ code: "RATE_LIMITED", retryAfter: 504 });
        expect(errorCode(error)).toBe("RATE_LIMITED");
        expect(failureOf(error, "details")).toEqual({ kind: "rateLimited", retryAfter: 504 });
    });

    it("keeps an unavailable provider distinct from an unconfigured one and ignores invalid delays", () => {
        const down = new ConvexError({ code: "UNAVAILABLE", retryAfter: -1 });
        expect(failureOf(down, "details")).toEqual({ kind: "unavailable" });
        expect(failureOf(new ConvexError({ code: "STORAGE_UNCONFIGURED" }), "details")).toEqual({ kind: "server" });
    });

    it("does not trust a code in an ordinary error or a legacy string refusal", () => {
        expect(errorCode(new Error("RATE_LIMITED"))).toBeNull();
        expect(errorCode(new ConvexError("UNAVAILABLE"))).toBeNull();
    });
});
