import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { ownEntriesSince, REGULAR_ENTRIES, regularsOfferDue } from "./regulars-offer";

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

    it("counts from the day after an import, in the ledger's zone", () => {
        const caracas = namedZone("America/Caracas") ?? undefined;
        // 9 p.m. on January 1 in Caracas, already January 2 in UTC.
        expect(ownEntriesSince(Date.UTC(2027, 0, 2, 1), caracas)).toBe(Date.UTC(2027, 0, 2, 4));
        expect(ownEntriesSince(null, caracas)).toBe(0);
    });
});
