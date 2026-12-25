import { CALENDAR_DAY_VECTORS } from "@outlayr/money/calendar-vectors";
import { expect, test } from "vite-plus/test";

import { probeIn } from "./dst-probe";

const onDeviceIn = (
    zone: string,
    cases: { firstDayOfMonth: number | null; instant: string; monthsAgo: number }[]
): unknown => JSON.parse(probeIn(zone, ["calendar-days"], JSON.stringify(cases)));

test.each([...new Set(CALENDAR_DAY_VECTORS.map((vector) => vector.zone))])(
    "the device calendar files the shared calendar days in %s",
    (zone) => {
        const vectors = CALENDAR_DAY_VECTORS.filter((vector) => vector.zone === zone);
        expect(
            onDeviceIn(
                zone,
                vectors.map(({ instant, window }) => ({
                    firstDayOfMonth: window?.firstDayOfMonth ?? null,
                    instant,
                    monthsAgo: window?.monthsAgo ?? 0,
                }))
            )
        ).toStrictEqual(
            vectors.map(({ day, iso, month, window }) => ({
                day,
                iso,
                month,
                window: window
                    ? { end: window.end, firstDayOfMonth: window.firstDayOfMonth, start: window.start }
                    : null,
            }))
        );
    }
);
