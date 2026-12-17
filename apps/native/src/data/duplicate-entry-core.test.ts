import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { duplicateDayWindow, matchingEntry } from "./duplicate-entry-core";
import type { DuplicateRow, DuplicateTarget } from "./duplicate-entry-core";

const DATE = new Date("2026-06-10T15:00:00Z");

function row(overrides: Partial<DuplicateRow> = {}): DuplicateRow {
    return {
        amount: 10,
        currency: "USD",
        date: DATE,
        id: "existing",
        note: "Panadería",
        ...overrides,
    };
}

function target(overrides: Partial<DuplicateTarget> = {}): DuplicateTarget {
    return {
        amount: 10,
        currency: "USD",
        merchant: "panaderia",
        ...overrides,
    };
}

describe("matching an entry being typed against existing entries", () => {
    it("folds accents and case in the merchant, so Panadería matches panaderia", () => {
        expect(matchingEntry([row()], target({ merchant: "PANADERIA" }), "USD")?.id).toBe("existing");
    });

    it("matches a row with no stored currency only in the ledger currency", () => {
        const rows = [row({ currency: null })];
        expect(matchingEntry(rows, target({ currency: "USD" }), "USD")?.id).toBe("existing");
        expect(matchingEntry(rows, target({ currency: "EUR" }), "USD")).toBeNull();
    });
});

describe("the day window in the ledger zone", () => {
    it("keeps a late evening in a UTC-4 zone on its own local day", () => {
        const zone = namedZone("America/Caracas");
        if (zone === null) {
            throw new Error("America/Caracas zone unavailable");
        }
        // 23:30 on 17 June local is 03:30Z on the 18th; 00:30 on the 18th local is 04:30Z, an hour later.
        const late = new Date("2026-06-18T03:30:00Z");
        const nextLocalDay = new Date("2026-06-18T04:30:00Z");
        const window = duplicateDayWindow(late, zone);
        expect(window.start.toISOString()).toBe("2026-06-17T04:00:00.000Z");
        expect(window.end.toISOString()).toBe("2026-06-18T04:00:00.000Z");
        expect(late >= window.start && late < window.end).toBe(true);
        expect(nextLocalDay < window.start || nextLocalDay >= window.end).toBe(true);
    });

    it("ends at the next midnight on the day DST skipped Santiago's midnight", () => {
        const zone = namedZone("America/Santiago");
        if (zone === null) {
            throw new Error("America/Santiago zone unavailable");
        }
        // 8 September 2024 started at 01:00; stepping a day from that start would end at 01:00 on the 9th.
        const window = duplicateDayWindow(new Date("2024-09-08T16:00:00Z"), zone);
        expect(window.end.toISOString()).toBe("2024-09-09T03:00:00.000Z");
    });
});
