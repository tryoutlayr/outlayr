import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { EN } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";
import { translate } from "@/i18n/translate";

import { rateDeltaLine, sameTimeYesterday, transactionWhenLabel } from "./transaction-form-labels";

const en: TranslateFn = (key, params) => translate(key, { catalog: EN, fallback: EN, params });

describe("rateDeltaLine", () => {
    const line = (code: string, difference: number) =>
        rateDeltaLine(en, { bcv: false, code, difference, language: "en", percent: 0.01 });

    it("names a difference only when it survives the currency's own rounding", () => {
        expect(line("JPY", 0.3)).toBe("Same as official");
        expect(line("JPY", 0.6)).toBe("Same as official · ¥1 more than at official");
        expect(line("USD", 0.3)).toBe("Same as official · $0.30 more than at official");
    });
});

describe("sameTimeYesterday", () => {
    it.each([
        // Late evening in Caracas is already the next day in UTC.
        ["America/Caracas", "2027-01-03T03:45:00Z", "2027-01-02T03:45:00.000Z"],
        ["America/Caracas", "2027-01-03T04:05:00Z", "2027-01-02T04:05:00.000Z"],
        // Santiago skips midnight on September 6, so that day is 23 hours long.
        ["America/Santiago", "2026-09-07T03:30:00Z", "2026-09-06T04:30:00.000Z"],
        // Nuuk skips 23:00 to midnight on March 27, so that time would roll into today.
        ["America/Nuuk", "2027-03-29T00:30:00Z", "2027-03-28T00:59:59.999Z"],
    ])("lands on the ledger's yesterday in %s at %s", (name, now, yesterday) => {
        const zone = namedZone(name);
        expect(zone).not.toBeNull();
        expect(zone && sameTimeYesterday(new Date(now), zone).toISOString()).toBe(yesterday);
    });
});

describe("transactionWhenLabel", () => {
    const now = new Date(2026, 7, 18, 14, 30);

    it("says today for any time on the current day", () => {
        expect(transactionWhenLabel(en, { date: new Date(2026, 7, 18, 1), interval: null, language: "en", now })).toBe(
            "today"
        );
    });

    it("says yesterday across a daylight-saving boundary", () => {
        const originalTimezone = process.env.TZ;
        process.env.TZ = "America/New_York";
        try {
            expect(
                transactionWhenLabel(en, {
                    date: new Date(2026, 2, 8, 23),
                    interval: null,
                    language: "en",
                    now: new Date(2026, 2, 9, 14),
                })
            ).toBe("yesterday");
        } finally {
            process.env.TZ = originalTimezone;
        }
    });
});
