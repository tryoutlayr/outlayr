import { describe, expect, it } from "vite-plus/test";

import { authorId } from "./profile-authors";

const OWNER = "owner-1";
const ME = "me-2";

describe("authorId", () => {
    it("falls back to the owner on a row that predates the stamp", () => {
        expect(authorId(null, false, OWNER, ME)).toBe(OWNER);
    });

    it("attributes a row still queued here to the viewer, even in a shared profile", () => {
        expect(authorId(undefined, true, OWNER, ME)).toBe(ME);
        expect(authorId(null, true, OWNER, ME)).toBe(ME);
    });
});
