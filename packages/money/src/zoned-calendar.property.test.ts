import { assert, date, integer, property, record } from "fast-check";
import type { Arbitrary } from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { startOfDay } from "./calendar";
import { DEVICE_ZONE, namedZone, zonedCalendar } from "./zoned-calendar";
import type { ZonedCalendar } from "./zoned-calendar";

const ZONES = [
    "America/Caracas",
    "Europe/Madrid",
    "America/Santiago",
    "America/Sao_Paulo",
    "America/New_York",
    "Pacific/Pago_Pago",
    "Pacific/Tongatapu",
    "Asia/Kolkata",
    "Australia/Lord_Howe",
];
const min = Date.UTC(2020, 0, 1);
const max = Date.UTC(2031, 0, 1);
const monthShift = integer({ min: -24, max: 24 });
const inputs = record({
    instant: date({ min: new Date(min), max: new Date(max), noInvalidDate: true }),
    ms: integer({ min, max }),
    days: integer({ min: -400, max: 400 }),
    firstWeekday: integer({ min: 1, max: 7 }),
    firstDayOfMonth: integer({ min: 1, max: 28 }),
    months: monthShift,
    offset: monthShift,
    day: integer({ min: 0, max: 31 }),
});

type Input = typeof inputs extends Arbitrary<infer T> ? T : never;

function results(cal: ZonedCalendar, input: Input) {
    const { instant, ms, days, firstWeekday, firstDayOfMonth, months, offset, day } = input;
    return {
        calendar: cal.calendar(instant),
        startOfDay: cal.startOfDay(instant),
        firstOfMonth: cal.firstOfMonth(instant),
        startOfWeek: cal.startOfWeek(instant, firstWeekday),
        monthPeriodStart: cal.monthPeriodStart(instant, firstDayOfMonth, offset),
        startOfYear: cal.startOfYear(instant),
        addDays: cal.addDays(instant, days),
        addMonths: cal.addMonths(instant, months),
        startOfLocalDay: cal.startOfLocalDay(ms),
        addLocalDays: cal.addLocalDays(ms, days),
        addLocalMonths: cal.addLocalMonths(ms, months),
        dayKey: cal.dayKey(ms),
        nextDayStart: cal.nextDayStart(ms),
        parts: cal.parts(ms),
        at: cal.at(instant.getUTCFullYear(), months, day, instant.getUTCHours(), instant.getUTCMinutes()),
    };
}

const device = zonedCalendar(DEVICE_ZONE);

describe.each(ZONES)("named calendar for %s", (zone) => {
    let hostZone: string | undefined;

    beforeAll(() => {
        hostZone = process.env.TZ;
        process.env.TZ = "UTC";
    });

    afterAll(() => {
        if (hostZone === undefined) {
            delete process.env.TZ;
        } else {
            process.env.TZ = hostZone;
        }
    });

    it("matches the local helpers even when the host moves from UTC to Tokyo", () => {
        const named = namedZone(zone);
        expect.assert(named);
        const cal = zonedCalendar(named);
        assert(
            property(inputs, (input) => {
                process.env.TZ = zone;
                const expected = results(device, input);
                const skippedSantiagoMidnight = zone === "America/Santiago" && expected.startOfDay.getHours() === 1;
                // Legacy carries Sunday's 01:00 into an earlier weekday whose midnight exists.
                if (skippedSantiagoMidnight && input.firstWeekday !== 1) {
                    expected.startOfWeek = startOfDay(expected.startOfWeek);
                }
                for (const host of ["UTC", "Asia/Tokyo"]) {
                    process.env.TZ = host;
                    expect(results(cal, input)).toStrictEqual(expected);
                }
            }),
            { numRuns: 200 }
        );
    });
});
