import { describe, expect, it } from "vite-plus/test";

import { zoneChoices, zoneCity } from "./zone-choices";

describe("zone choices", () => {
    it("adds an unlisted zone, drops invalid ids and sorts by the offset at the given instant", () => {
        const winter = Date.UTC(2026, 0, 15, 12);
        const choices = zoneChoices(winter, ["America/Noronha", "Mars/Olympus", "America/Caracas", null]);
        const ids = choices.map((choice) => choice.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toContain("America/Noronha");
        expect(ids).not.toContain("Mars/Olympus");
        expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");

        const ordered = choices.slice(1).every((after, index) => {
            const before = choices[index];
            if (before === undefined) {
                return false;
            }
            return (
                before.offsetMinutes < after.offsetMinutes ||
                (before.offsetMinutes === after.offsetMinutes && before.city.localeCompare(after.city) <= 0)
            );
        });
        expect(ordered).toBeTruthy();

        const offsetOf = (instant: number, id: string) =>
            zoneChoices(instant, [id]).find((choice) => choice.id === id)?.offsetMinutes;
        expect(offsetOf(winter, "America/New_York")).toBe(-300);
        expect(offsetOf(winter, "Europe/Madrid")).toBe(60);
        expect(offsetOf(winter, "Australia/Sydney")).toBe(660);
        expect(offsetOf(winter, "Pacific/Auckland")).toBe(780);

        const summer = Date.UTC(2026, 6, 15, 12);
        expect(offsetOf(summer, "America/New_York")).toBe(-240);
        expect(offsetOf(summer, "Europe/Madrid")).toBe(120);
        expect(offsetOf(summer, "Australia/Sydney")).toBe(600);
        expect(offsetOf(summer, "Pacific/Auckland")).toBe(720);
        const summerIds = zoneChoices(summer, [null]).map((choice) => choice.id);
        expect(summerIds.indexOf("America/Los_Angeles")).toBeLessThan(summerIds.indexOf("America/Caracas"));
        expect(summerIds.indexOf("America/Caracas")).toBeLessThan(summerIds.indexOf("America/New_York"));
        expect(summerIds.indexOf("America/New_York")).toBeLessThan(summerIds.indexOf("Europe/London"));
        expect(summerIds.indexOf("Europe/London")).toBeLessThan(summerIds.indexOf("Europe/Madrid"));
        expect(summerIds.indexOf("Asia/Tokyo")).toBeLessThan(summerIds.indexOf("Australia/Sydney"));
        expect(summerIds.indexOf("Pacific/Auckland")).toBeLessThan(summerIds.indexOf("Pacific/Kiritimati"));
    });
});
