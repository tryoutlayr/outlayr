import { describe, expect, it, test } from "vite-plus/test";

import { detectDecimalSeparator, parseCsvDate } from "./csv-read";
import { serializeCsvAmount } from "./transaction-csv";
import { namedZone } from "./zoned-calendar";

describe("serializeCsvAmount", () => {
    it("keeps precision the currency's minor units would round away", () => {
        expect(serializeCsvAmount(0.125, "USD")).toBe("0.125");
    });
});

describe("detectDecimalSeparator", () => {
    it("reads a European column when both separators appear", () => {
        expect(detectDecimalSeparator(["1.234,56", "9,90"])).toBe(",");
    });

    it("treats a lone three-digit tail as grouping, not a decimal", () => {
        expect(detectDecimalSeparator(["1,234", "5,678"])).toBe(".");
    });
});

describe("parseCsvDate with a month name", () => {
    it("reads a 12-hour time after the date", () => {
        expect(parseCsvDate("Oct 9, 2026 3:05 PM", "MMMM d, yyyy")).toStrictEqual(new Date(2026, 9, 9, 15, 5));
        expect(parseCsvDate("October 9, 2026 12:30 AM", "MMMM d, yyyy")).toStrictEqual(new Date(2026, 9, 9, 0, 30));
    });

    it("rejects a time that would roll over rather than shifting it", () => {
        expect(parseCsvDate("October 9, 2026 3:90 PM", "MMMM d, yyyy")).toBeNull();
        expect(parseCsvDate("October 9, 2026 13:05 PM", "MMMM d, yyyy")).toBeNull();
    });

    it("reads a time after a day-first date", () => {
        expect(parseCsvDate("9 de octubre de 2026 21:30", "d MMMM yyyy")).toStrictEqual(new Date(2026, 9, 9, 21, 30));
        expect(parseCsvDate("9 de octubre de 2026 9:30 p. m.", "d MMMM yyyy")).toStrictEqual(
            new Date(2026, 9, 9, 21, 30)
        );
    });
});

test("files date-only CSV cells at ledger midnight and defaults to device midnight", () => {
    const zone = namedZone("America/Caracas");
    if (!zone) {
        throw new Error("missing Caracas zone");
    }
    expect(parseCsvDate("2026-12-15", "yyyy-MM-dd", zone)).toStrictEqual(new Date("2026-12-15T04:00:00Z"));
    expect(parseCsvDate("2026-12-15", "yyyy-MM-dd")).toStrictEqual(new Date(2026, 11, 15));
    expect(parseCsvDate("2026-12-15T01:30:00", "ISO", zone)).toStrictEqual(new Date("2026-12-15T05:30:00Z"));
    expect(parseCsvDate("2026-12-15T01:30:00Z", "ISO", zone)).toStrictEqual(new Date("2026-12-15T01:30:00Z"));
});
