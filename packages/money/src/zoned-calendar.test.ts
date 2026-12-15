import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { DEVICE_ZONE, fromPickerDate, namedZone, toPickerDate, zonedCalendar } from "./zoned-calendar";

describe("native picker wall times", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("keeps the device's second 02:30 untouched in both directions", () => {
        vi.stubEnv("TZ", "Europe/Madrid");
        const second = new Date("2026-10-25T01:30Z");
        expect(toPickerDate(second, DEVICE_ZONE)).toBe(second);
        expect(fromPickerDate(second, DEVICE_ZONE)).toBe(second);
    });

    it.each([
        ["2026-03-29T00:30:45.123Z", "2026-03-29T05:30:45.123Z"],
        ["2026-10-25T00:30:45.123Z", "2026-10-25T06:30:45.123Z"],
    ])("round-trips Madrid and Caracas on a clock change at %s", (madridIso, caracasIso) => {
        const madrid = new Date(madridIso);
        const caracas = new Date(caracasIso);
        for (const [device, home, entry, shown] of [
            ["Europe/Madrid", "America/Caracas", caracas, madrid],
            ["America/Caracas", "Europe/Madrid", madrid, caracas],
        ] as const) {
            vi.stubEnv("TZ", device);
            const zone = namedZone(home);
            expect.assert(zone);
            const picked = toPickerDate(entry, zone);
            expect(picked).toStrictEqual(shown);
            expect(fromPickerDate(picked, zone)).toStrictEqual(entry);
        }
    });

    it("advances a missing 02:30 to 03:30 on whichever clock skips it", () => {
        const missing = new Date("2026-03-29T06:30Z");
        const advanced = new Date("2026-03-29T01:30Z");
        const caracas = namedZone("America/Caracas");
        const madrid = namedZone("Europe/Madrid");
        expect.assert(caracas && madrid);
        vi.stubEnv("TZ", "Europe/Madrid");
        expect(toPickerDate(missing, caracas)).toStrictEqual(advanced);
        vi.stubEnv("TZ", "America/Caracas");
        expect(fromPickerDate(missing, madrid)).toStrictEqual(advanced);
    });
});

function calendarFor(zone: string) {
    const named = namedZone(zone);
    expect.assert(named);
    return zonedCalendar(named);
}

describe("local day boundaries", () => {
    it.each([
        {
            bug: "Caracas at 23:30 still belongs to the previous UTC date",
            zone: "America/Caracas",
            instant: "2025-01-01T03:30Z",
            key: "2024-12-31",
            start: "2024-12-31T04:00:00.000Z",
            next: "2025-01-01T04:00:00.000Z",
        },
        {
            bug: "Caracas at 00:30 has crossed the year boundary",
            zone: "America/Caracas",
            instant: "2025-01-01T04:30Z",
            key: "2025-01-01",
            start: "2025-01-01T04:00:00.000Z",
            next: "2025-01-02T04:00:00.000Z",
        },
        {
            bug: "Madrid's spring day lasts only 23 hours",
            zone: "Europe/Madrid",
            instant: "2024-03-31T12:00Z",
            key: "2024-03-31",
            start: "2024-03-30T23:00:00.000Z",
            next: "2024-03-31T22:00:00.000Z",
        },
        {
            bug: "Madrid's second 02:30 still belongs to the same 25-hour day",
            zone: "Europe/Madrid",
            instant: "2024-10-27T01:30Z",
            key: "2024-10-27",
            start: "2024-10-26T22:00:00.000Z",
            next: "2024-10-27T23:00:00.000Z",
        },
        {
            bug: "Santiago starts at 01:00 and returns to midnight the next day",
            zone: "America/Santiago",
            instant: "2024-09-08T04:30Z",
            key: "2024-09-08",
            start: "2024-09-08T04:00:00.000Z",
            next: "2024-09-09T03:00:00.000Z",
        },
        {
            bug: "Pago Pago is still in December before 11:00 UTC",
            zone: "Pacific/Pago_Pago",
            instant: "2025-01-01T10:59Z",
            key: "2024-12-31",
            start: "2024-12-31T11:00:00.000Z",
            next: "2025-01-01T11:00:00.000Z",
        },
        {
            bug: "Pago Pago crosses into January at 11:00 UTC on January 1",
            zone: "Pacific/Pago_Pago",
            instant: "2025-01-01T11:00Z",
            key: "2025-01-01",
            start: "2025-01-01T11:00:00.000Z",
            next: "2025-01-02T11:00:00.000Z",
        },
        {
            bug: "Tongatapu is still in December a minute before its midnight",
            zone: "Pacific/Tongatapu",
            instant: "2024-12-31T10:59Z",
            key: "2024-12-31",
            start: "2024-12-30T11:00:00.000Z",
            next: "2024-12-31T11:00:00.000Z",
        },
        {
            bug: "Tongatapu is already in January at 11:00 UTC on December 31",
            zone: "Pacific/Tongatapu",
            instant: "2024-12-31T11:00Z",
            key: "2025-01-01",
            start: "2024-12-31T11:00:00.000Z",
            next: "2025-01-01T11:00:00.000Z",
        },
    ])("$bug", ({ zone, instant, key, start, next }) => {
        const cal = calendarFor(zone);
        const ms = Date.parse(instant);
        expect(cal.dayKey(ms)).toBe(key);
        expect(cal.startOfDay(new Date(ms)).toISOString()).toBe(start);
        expect(cal.nextDayStart(ms).toISOString()).toBe(next);
    });
});

describe("period boundaries", () => {
    it.each([
        {
            bug: "before January 15 the period starts in the previous year",
            instant: "2025-01-15T03:30Z",
            anchor: 15,
            start: "2024-12-15T04:00:00.000Z",
        },
        {
            bug: "before March 28 the period starts in February",
            instant: "2024-03-27T16:00Z",
            anchor: 28,
            start: "2024-02-28T04:00:00.000Z",
        },
    ])("$bug", ({ instant, anchor, start }) => {
        const cal = calendarFor("America/Caracas");
        expect(cal.monthPeriodStart(new Date(instant), anchor).toISOString()).toBe(start);
    });

    it.each([
        { bug: "Sunday starts at the first real instant", weekday: 1, start: "2024-09-08T04:00:00.000Z" },
        { bug: "Monday does not inherit Sunday's skipped midnight", weekday: 2, start: "2024-09-02T04:00:00.000Z" },
    ])("$bug", ({ weekday, start }) => {
        const cal = calendarFor("America/Santiago");
        expect(cal.startOfWeek(new Date("2024-09-08T12:00Z"), weekday).toISOString()).toBe(start);
    });

    it.each([
        {
            bug: "August 31 plus six months clamps to February 28",
            instant: "2024-08-31T16:00Z",
            months: 6,
            start: "2025-02-28T04:00:00.000Z",
        },
        {
            bug: "January 31 plus one month preserves leap day",
            instant: "2024-01-31T16:00Z",
            months: 1,
            start: "2024-02-29T04:00:00.000Z",
        },
    ])("$bug", ({ instant, months, start }) => {
        const cal = calendarFor("America/Caracas");
        expect(cal.addLocalMonths(Date.parse(instant), months).toISOString()).toBe(start);
    });
});

describe("wall time construction", () => {
    it.each([
        {
            bug: "New York advances a nonexistent 02:30 to 03:30",
            zone: "America/New_York",
            args: [2024, 2, 10, 2, 30],
            expected: "2024-03-10T07:30:00.000Z",
        },
        {
            bug: "Madrid chooses the earlier 02:30",
            zone: "Europe/Madrid",
            args: [2024, 9, 27, 2, 30],
            expected: "2024-10-27T00:30:00.000Z",
        },
        {
            bug: "Lord Howe advances a nonexistent 02:15 by only half an hour",
            zone: "Australia/Lord_Howe",
            args: [2024, 9, 6, 2, 15],
            expected: "2024-10-05T15:45:00.000Z",
        },
        {
            bug: "month 12 and day zero normalize before applying the offset",
            zone: "Asia/Kolkata",
            args: [2024, 12, 0],
            expected: "2024-12-30T18:30:00.000Z",
        },
    ] as const)("$bug", ({ zone, args, expected }) => {
        const [year, month, day, hours, minutes] = args;
        expect(calendarFor(zone).at(year, month, day, hours, minutes).toISOString()).toBe(expected);
    });
});
