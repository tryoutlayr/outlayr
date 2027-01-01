import { describe, expect, it } from "vite-plus/test";

import { lockGate, lockIsUnenforceable } from "./app-lock";

describe("app lock gate", () => {
    it("stays open while the setting is off", () => {
        expect(lockGate(false, false, null)).toBe("open");
        expect(lockGate(false, false, true)).toBe("open");
    });

    it("is shut on the frame before the enrolment probe answers", () => {
        expect(lockGate(true, false, null)).toBe("shut");
    });

    it("opens once the session is authenticated", () => {
        expect(lockGate(true, true, true)).toBe("open");
    });

    it("opens on a device that could never answer the prompt", () => {
        expect(lockGate(true, false, false)).toBe("open");
    });
});

describe("app lock failures", () => {
    it("treats a device that cannot answer as unenforceable", () => {
        expect(lockIsUnenforceable("not_enrolled")).toBe(true);
        expect(lockIsUnenforceable("not_available")).toBe(true);
        expect(lockIsUnenforceable("passcode_not_set")).toBe(true);
    });

    it("keeps a hardware lockout enforceable, since the passcode still answers", () => {
        expect(lockIsUnenforceable("lockout")).toBe(false);
        expect(lockIsUnenforceable("authentication_failed")).toBe(false);
        expect(lockIsUnenforceable("user_cancel")).toBe(false);
    });
});
