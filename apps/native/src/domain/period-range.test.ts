import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { formatDayRange } from "./dates";
import { currentPeriod, DAYS_AROUND, daysAroundToday } from "./period-range";

const SUNDAY = 1;
const MONDAY = 2;

function zoneOf(name: string): LedgerZone {
    const zone = namedZone(name);
    if (zone === null) {
        throw new Error(`no zone data for ${name}`);
    }
    return zone;
}

function week(at: string, firstWeekday: number, name: string) {
    const zone = zoneOf(name);
    const { last, start } = currentPeriod(Date.parse(at), BUDGET_TYPE.week, { firstDayOfMonth: 1, firstWeekday }, zone);
    const { dayKey } = zonedCalendar(zone);
    return `${dayKey(start.getTime())} ${dayKey(last.getTime())}`;
}

function month(at: string, firstDayOfMonth: number, name: string) {
    const zone = zoneOf(name);
    const { last, start } = currentPeriod(
        Date.parse(at),
        BUDGET_TYPE.month,
        { firstDayOfMonth, firstWeekday: MONDAY },
        zone
    );
    return formatDayRange(start, last, "es", zone);
}

describe("the current week", () => {
    it("crosses the year on either first day", () => {
        expect(week("2026-12-31T16:00:00Z", MONDAY, "America/Caracas")).toBe("2026-12-28 2027-01-03");
        expect(week("2026-12-31T16:00:00Z", SUNDAY, "America/Caracas")).toBe("2026-12-27 2027-01-02");
    });

    it("moves almost a week when today is Sunday", () => {
        expect(week("2027-01-03T16:00:00Z", MONDAY, "America/Caracas")).toBe("2026-12-28 2027-01-03");
        expect(week("2027-01-03T16:00:00Z", SUNDAY, "America/Caracas")).toBe("2027-01-03 2027-01-09");
    });

    it("follows the ledger's day, not the phone's", () => {
        // Still Sunday in Honolulu, already Monday in Auckland.
        expect(week("2026-11-02T03:00:00Z", MONDAY, "Pacific/Honolulu")).toBe("2026-10-26 2026-11-01");
        expect(week("2026-11-02T03:00:00Z", MONDAY, "Pacific/Auckland")).toBe("2026-11-02 2026-11-08");
    });

    it("keeps seven days when one of them is 23 or 25 hours long", () => {
        expect(week("2026-03-28T12:00:00Z", MONDAY, "Europe/Madrid")).toBe("2026-03-23 2026-03-29");
        expect(week("2026-10-24T12:00:00Z", SUNDAY, "Europe/Madrid")).toBe("2026-10-18 2026-10-24");
        // Santiago skips midnight on this Sunday.
        expect(week("2026-09-06T15:00:00Z", MONDAY, "America/Santiago")).toBe("2026-08-31 2026-09-06");
        expect(week("2026-09-06T15:00:00Z", SUNDAY, "America/Santiago")).toBe("2026-09-06 2026-09-12");
    });
});

describe("the days the strip slides over", () => {
    it.each(["America/Santiago", "Europe/Madrid", "Pacific/Auckland", "Asia/Kathmandu"])(
        "holds the week on both first days, every day of a year in %s",
        (name) => {
            const zone = zoneOf(name);
            const { addLocalDays, dayKey } = zonedCalendar(zone);
            let now = Date.parse("2026-01-01T12:00:00Z");
            for (let day = 0; day < 366; day += 1) {
                const days = daysAroundToday(now, zone).map(({ key }) => key);
                expect(new Set(days).size).toBe(days.length);
                expect(days[DAYS_AROUND]).toBe(dayKey(now));
                for (const firstWeekday of [SUNDAY, MONDAY]) {
                    const { last, start } = currentPeriod(
                        now,
                        BUDGET_TYPE.week,
                        { firstDayOfMonth: 1, firstWeekday },
                        zone
                    );
                    const first = days.indexOf(dayKey(start.getTime()));
                    expect(first).toBeGreaterThanOrEqual(0);
                    expect(days[first + 6]).toBe(dayKey(last.getTime()));
                }
                now = addLocalDays(now, 1);
            }
        }
    );
});

describe("naming a range of days", () => {
    it("says the month once only when both days share it", () => {
        expect(month("2026-12-31T16:00:00Z", 1, "America/Caracas")).toBe("Del 1 al 31 de diciembre");
        expect(month("2027-01-10T16:00:00Z", 15, "America/Caracas")).toBe("Del 15 de diciembre al 14 de enero");
        expect(month("2027-02-28T16:00:00Z", 1, "America/Caracas")).toBe("Del 1 al 28 de febrero");
    });

    it("keeps the German ordinal's full stop", () => {
        const zone = zoneOf("America/Caracas");
        const { last, start } = currentPeriod(
            Date.parse("2026-12-31T16:00:00Z"),
            BUDGET_TYPE.week,
            { firstDayOfMonth: 1, firstWeekday: MONDAY },
            zone
        );
        expect(formatDayRange(start, last, "de", zone)).toBe("28. Dezember bis 3. Januar");
    });

    it("writes the first of the month as French does", () => {
        const zone = zoneOf("America/Caracas");
        const { last, start } = currentPeriod(
            Date.parse("2026-12-31T16:00:00Z"),
            BUDGET_TYPE.month,
            { firstDayOfMonth: 1, firstWeekday: MONDAY },
            zone
        );
        expect(formatDayRange(start, last, "fr", zone)).toBe("Du 1er au 31 décembre");
    });
});
