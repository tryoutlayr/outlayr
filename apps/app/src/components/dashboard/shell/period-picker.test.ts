import { describe, expect, it } from "vite-plus/test";

import { periodTitleFor } from "@/components/dashboard/home/format";

import { rangeTitleFor } from "./period-picker";

const short = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const date = {
    monthShort: (key: string) => short.format(new Date(`${key}-15T12:00:00Z`)),
};

describe("rangeTitleFor", () => {
    const calendar = periodTitleFor(1, "", "en");

    it("names a calendar quarter and year by their month spans", () => {
        expect(rangeTitleFor("2026-12", "quarter", 1, date, "en", calendar)).toBe("Oct - Dec 2026");
        expect(rangeTitleFor("2026-12", "year", 1, date, "en", calendar)).toBe("Jan - Dec 2026");
    });

    it("names both years when a calendar quarter crosses New Year", () => {
        expect(rangeTitleFor("2027-01", "quarter", 1, date, "en", calendar)).toBe("Nov 2026 - Jan 2027");
    });

    it("names both dates when a payday quarter crosses New Year", () => {
        const payday = periodTitleFor(15, "", "en");
        expect(rangeTitleFor("2026-12", "quarter", 15, date, "en", payday)).toBe("Oct 15, 2026 - Jan 14, 2027");
    });
});
