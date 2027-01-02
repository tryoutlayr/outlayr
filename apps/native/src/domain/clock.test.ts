import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { clockAdvances, nextClockTick, nextClockWake } from "./clock";
import { probeIn } from "./dst-probe";

const HOUR_MS = 3_600_000;

function wallTime(ms: number): [number, number, number, number] {
    const d = new Date(ms);
    return [d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()];
}

interface DstProbeResult {
    arrival: [number, number, number, number];
    offset: number;
    tick: number;
}

/** Wall-clock tuples, not epoch ms, so this process's zone cannot shift "local midnight". */
function ticksIn(zone: string, dateArgs: [number, number, number, number][]): DstProbeResult[] {
    return JSON.parse(probeIn(zone, ["clock"], JSON.stringify(dateArgs)));
}

describe("next clock tick", () => {
    it("lands on the next local midnight from an arbitrary instant", () => {
        const now = new Date(2025, 6, 15, 9, 41, 12, 345).getTime();

        expect(wallTime(now + nextClockTick(now))).toStrictEqual([0, 0, 0, 0]);
    });

    it("arms for the following midnight when armed exactly at one", () => {
        const midnight = new Date(2025, 6, 15).getTime();

        const tick = nextClockTick(midnight);

        expect(tick > 0).toBeTruthy();
        expect(wallTime(midnight + tick)).toStrictEqual([0, 0, 0, 0]);
        expect(new Date(midnight + tick).getDate()).toBe(16);
    });

    it("spans 23 hours on the day a clock springs forward, not 24", () => {
        const [before, after] = ticksIn("America/New_York", [
            [2026, 2, 8, 0],
            [2026, 2, 9, 0],
        ]);
        if (before === undefined || after === undefined) {
            throw new Error("expected two ticks");
        }

        expect(before.offset).not.toBe(after.offset);
        expect(before.tick).toBe(23 * HOUR_MS);
    });

    it("spans 25 hours on the day a clock falls back", () => {
        const [before, after] = ticksIn("America/New_York", [
            [2026, 10, 1, 0],
            [2026, 10, 2, 0],
        ]);
        if (before === undefined || after === undefined) {
            throw new Error("expected two ticks");
        }

        expect(before.offset).not.toBe(after.offset);
        expect(before.tick).toBe(25 * HOUR_MS);
    });

    it("never arms for zero, on any hour of a year that shifts twice", () => {
        const dateArgs: [number, number, number, number][] = [];
        for (let day = 0; day < 365; day += 1) {
            for (let hour = 0; hour < 24; hour += 1) {
                dateArgs.push([2026, 0, 1 + day, hour]);
            }
        }

        const misses = ticksIn("America/New_York", dateArgs).flatMap(({ tick, arrival }, index) =>
            tick > 0 && arrival.every((part) => part === 0) ? [] : [dateArgs[index]]
        );

        expect(misses).toStrictEqual([]);
    });

    it.each<{ zone: string; dateArgs: [number, number, number, number][]; hours: number[] }>([
        // 23:59 on September 5 is followed by 01:00 on the 6th.
        {
            zone: "America/Santiago",
            dateArgs: [
                [2026, 8, 5, 22],
                [2026, 8, 6, 1],
                [2026, 8, 6, 22],
            ],
            hours: [2, 23, 2],
        },
        // 22:59 on March 28 is followed by 00:00 on the 29th.
        {
            zone: "America/Nuuk",
            dateArgs: [
                [2026, 2, 27, 23],
                [2026, 2, 28, 22],
            ],
            hours: [1, 1],
        },
        // November 2, 2025 has two midnights, an hour apart.
        {
            zone: "America/Havana",
            dateArgs: [
                [2025, 10, 1, 23],
                [2025, 10, 2, 0],
            ],
            hours: [1, 25],
        },
    ])("wakes at the first instant of the next day around a clock change in $zone", ({ zone, dateArgs, hours }) => {
        const ledgerZone = namedZone(zone);
        if (ledgerZone === null) {
            throw new Error(`expected ${zone}`);
        }
        const { at } = zonedCalendar(ledgerZone);

        const named = dateArgs.map((args) => nextClockTick(at(...args).getTime(), ledgerZone) / HOUR_MS);
        const device = ticksIn(zone, dateArgs).map(({ tick }) => tick / HOUR_MS);

        expect(named).toStrictEqual(hours);
        expect(device).toStrictEqual(hours);
    });
});

describe("next clock wake", () => {
    const now = new Date(2025, 6, 15, 14, 0, 0).getTime();

    it("wakes when a row later today lands, ahead of midnight", () => {
        const threePm = new Date(2025, 6, 15, 15, 0, 0).getTime();

        expect(nextClockWake(now, threePm)).toBe(HOUR_MS);
    });

    it("keeps midnight with no row, or a row already past, so a stale time cannot spin the timer", () => {
        expect(nextClockWake(now, null)).toBe(nextClockTick(now));
        expect(nextClockWake(now, now)).toBe(nextClockTick(now));
        expect(nextClockWake(now, now - HOUR_MS)).toBe(nextClockTick(now));
    });
});

describe("clock advance rule", () => {
    it("refuses a repeat, so a burst of triggers restates the reading once", () => {
        expect(clockAdvances(1000, 1000)).toBe(false);
    });

    it("refuses a regression right up to the tolerance", () => {
        const now = 10 * HOUR_MS;
        expect(clockAdvances(now, now - 60_000)).toBe(false);
    });

    it("takes a correction past the tolerance rather than staying in the future", () => {
        const now = 10 * HOUR_MS;
        expect(clockAdvances(now, now - 60_001)).toBe(true);
        expect(clockAdvances(now, now - 5 * HOUR_MS)).toBe(true);
    });
});
