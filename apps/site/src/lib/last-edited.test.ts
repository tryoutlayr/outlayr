import { describe, expect, it } from "vite-plus/test";

import { lastEdited } from "./last-edited";

const imported = new Date("2026-12-16T03:00:00Z");
const now = new Date("2026-12-19T12:00:00Z");
const iso = (date: Date) => date.toISOString().slice(0, 10);

describe("lastEdited", () => {
    it("ignores the import stamp on an entry nobody edited", () => {
        const entry = { createdAt: imported, updatedAt: new Date("2026-12-16T03:00:05Z"), checked: "2026-11-17" };
        expect(iso(lastEdited(entry, now))).toBe("2026-11-17");
    });

    it("moves to an edit published after the import day", () => {
        const entry = { createdAt: imported, updatedAt: new Date("2026-12-19T05:30:00Z"), updated: "2026-12-03" };
        expect(iso(lastEdited(entry, now))).toBe("2026-12-19");
    });

    it("keeps a post's publish day when it is later than its date", () => {
        const entry = { createdAt: imported, updatedAt: imported, date: "2026-12-07", published: "2026-12-14" };
        expect(iso(lastEdited(entry, now))).toBe("2026-12-14");
    });

    it("never dates a page in the future", () => {
        const entry = { createdAt: imported, updatedAt: imported, effective: "2027-01-15" };
        expect(lastEdited(entry, now)).toEqual(now);
    });

    it("falls back to updatedAt when there is no editorial date", () => {
        expect(lastEdited({ createdAt: imported, updatedAt: imported }, now)).toEqual(imported);
    });
});
