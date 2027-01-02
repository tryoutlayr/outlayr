import { describe, expect, it } from "vite-plus/test";

import { REGULAR_ENTRIES, regularsOfferDue } from "./regulars-offer";

const REGULAR = { accountsUsed: 4, dismissed: false, entries: REGULAR_ENTRIES, messageUp: false };

describe("who sees the offer for regulars", () => {
    it.each([
        ["a free regular using every free account", {}, true],
        ["one entry short", { entries: REGULAR_ENTRIES - 1 }, false],
        ["an account left", { accountsUsed: 3 }, false],
        ["over the cap after Pro lapsed", { accountsUsed: 7 }, false],
        ["on Pro, or with the plan still unknown", { accountsUsed: null }, false],
        ["closed before", { dismissed: true }, false],
        ["another message on the Log", { messageUp: true }, false],
    ])("%s", (_who, change, due) => {
        expect(regularsOfferDue({ ...REGULAR, ...change })).toBe(due);
    });
});
