import { describe, expect, it } from "vite-plus/test";

import { settingsOf, zoneOf } from "./ledger-view";
import { filedOn, ledgerZoneName } from "./ledger-zone";

const at = (iso: string) => Date.parse(iso);

// Each `mirrored` zone puts the instant on another day, so a resolver that let the phone's mirror win would fail.
const HOME_ZONE_DAYS = [
    {
        day: "2026-03-01T04:00:00Z",
        home: "America/Caracas",
        instant: "2026-03-01T04:00:00Z",
        mirrored: "Pacific/Honolulu",
        month: "2026-03-01T04:00:00Z",
        name: "Caracas, at the midnight that opens a month",
    },
    {
        day: "2026-03-29T22:00:00Z",
        home: "Europe/Madrid",
        instant: "2026-03-29T22:30:00Z",
        mirrored: "UTC",
        month: "2026-02-28T23:00:00Z",
        name: "Madrid, the first night after the clocks go forward",
    },
    {
        day: "2026-10-31T23:00:00Z",
        home: "Europe/Madrid",
        instant: "2026-10-31T23:30:00Z",
        mirrored: "America/Caracas",
        month: "2026-10-31T23:00:00Z",
        name: "Madrid, the month that opens a week after the clocks go back",
    },
    {
        day: "2026-09-06T04:00:00Z",
        home: "America/Santiago",
        instant: "2026-09-06T04:30:00Z",
        mirrored: "Pacific/Honolulu",
        month: "2026-09-01T04:00:00Z",
        name: "Santiago, a day whose midnight the clocks skip",
    },
    {
        day: "2025-12-31T11:00:00Z",
        home: "Pacific/Pago_Pago",
        instant: "2026-01-01T10:30:00Z",
        mirrored: "UTC",
        month: "2025-12-01T11:00:00Z",
        name: "Pago Pago, eleven hours behind, the last half hour of a year UTC has left",
    },
    {
        day: "2026-11-30T11:00:00Z",
        home: "Pacific/Tongatapu",
        instant: "2026-11-30T11:30:00Z",
        mirrored: "UTC",
        month: "2026-11-30T11:00:00Z",
        name: "Tonga, thirteen hours ahead, the first half hour of a month UTC has not reached",
    },
];

describe("the home zone days count in", () => {
    it.each(HOME_ZONE_DAYS)("$name", ({ day, home, instant, mirrored, month }) => {
        const settings = settingsOf([
            { key: "timeZone", value: mirrored },
            { key: "homeTimeZone", value: home },
        ]);
        const offsetAt = zoneOf(settings.timeZone, [], at(instant));
        expect(filedOn(at(instant), offsetAt)).toStrictEqual({ day: at(day), month: at(month) });
    });
});

describe("ledgerZoneName", () => {
    it("takes the home zone over the zone a phone mirrored", () => {
        expect(ledgerZoneName("America/Caracas", "Europe/Madrid")).toBe("America/Caracas");
    });

    it("keeps the mirrored zone while no home zone is set", () => {
        expect(ledgerZoneName(null, "Europe/Madrid")).toBe("Europe/Madrid");
    });

    it("skips a home zone Intl does not know", () => {
        expect(ledgerZoneName("Mars/Olympus", "Europe/Madrid")).toBe("Europe/Madrid");
    });
});
