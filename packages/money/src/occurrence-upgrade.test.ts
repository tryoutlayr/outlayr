import { afterEach, expect, test, vi } from "vite-plus/test";

import { occurrenceId } from "./occurrence";
import { nextDate, nextDateInZone, RECURRING_TYPE } from "./recurrence";
import { namedZone } from "./zoned-calendar";

const carriers = [
    { name: "31st", month: 0, day: 31, type: RECURRING_TYPE.monthly, count: 18 },
    { name: "1st", month: 1, day: 1, type: RECURRING_TYPE.monthly, count: 18 },
    { name: "Sunday", month: 1, day: 4, type: RECURRING_TYPE.weekly, count: 78 },
    { name: "leap", month: 1, day: 29, type: RECURRING_TYPE.yearly, count: 1 },
];
const clocks = [
    [0, 30],
    [1, 30],
    [9, 0],
    [20, 30],
] as const;

afterEach(() => vi.unstubAllEnvs());

function differences(device: string, home: string) {
    vi.stubEnv("TZ", device);
    const zone = namedZone(home);
    if (!zone) {
        throw new Error(home);
    }
    const changes = [];
    for (const { name, month, day, type, count } of carriers) {
        for (const [hour, minute] of clocks) {
            const parent = `${name} ${hour}:${String(minute).padStart(2, "0")}`;
            const date = new Date(2024, month, day, hour, minute);
            const occurrences = (advance: (from: Date) => Date | null) => {
                const ids = new Map<string, string>();
                let holding = date;
                for (let i = 0; i < count; i += 1) {
                    const next = advance(holding);
                    if (!next) {
                        throw new Error(parent);
                    }
                    ids.set(occurrenceId(parent, next), next.toISOString().slice(0, 10));
                    holding = next;
                }
                expect(ids.size).toBe(count);
                return ids;
            };
            const old = occurrences((from) => nextDate(from, type, 1, day));
            const upgraded = occurrences((from) => nextDateInZone(zone, from, type, 1, day));
            const lost = [...old].filter(([id]) => !upgraded.has(id)).map(([, utc]) => utc);
            const gained = [...upgraded].filter(([id]) => !old.has(id)).map(([, utc]) => utc);
            if (lost.length || gained.length) {
                changes.push({ parent, lost, gained });
            }
        }
    }
    return changes;
}

test.each(["America/Caracas", "Europe/Madrid", "America/Santiago"])(
    "upgrading in %s keeps all occurrence ids",
    (device) => {
        expect(differences(device, device)).toStrictEqual([]);
    }
);

// UTC dates hashed for each persisted anchor. Madrid's 01:30 falls on the previous UTC day only in summer.
const utcDay = (month: number, day: number) => new Date(Date.UTC(2024, month, day)).toISOString().slice(0, 10);
const months = Array.from({ length: 18 }, (_, i) => i + 2);
const ends = months.map((m) => utcDay(m, 0));
const penultimate = months.map((m) => utcDay(m, -1));
const starts = months.map((m) => utcDay(m, 1));
const earlierStarts = months.map((m) => utcDay(m - 1, 1));
const seconds = months.map((m) => utcDay(m - 1, 2));
const madridEnds = months.map((m) => utcDay(m, (m >= 4 && m <= 9) || m >= 15 ? -1 : 0));
const madridStarts = months.map((m) => utcDay(m, (m >= 3 && m <= 9) || m >= 15 ? 0 : 1));
const sundays = [
    ...Array.from({ length: 30 }, (_, i) => 7 + i * 7),
    ...Array.from({ length: 18 }, (_, i) => 371 + i * 7),
];
const previousUtcDay = (clock: string) => [
    { parent: `31st ${clock}`, lost: penultimate, gained: ends },
    { parent: `1st ${clock}`, lost: ends, gained: earlierStarts },
    { parent: `leap ${clock}`, lost: ["2025-02-27"], gained: ["2025-02-28"] },
];

test.each([
    {
        device: "Europe/Madrid",
        expected: [
            ...previousUtcDay("0:30"),
            { parent: "31st 1:30", lost: madridEnds, gained: starts },
            { parent: "1st 1:30", lost: madridStarts, gained: seconds },
            {
                parent: "Sunday 1:30",
                lost: sundays.map((d) => utcDay(3, d - 1)),
                gained: sundays.map((d) => utcDay(3, d)),
            },
            { parent: "leap 1:30", lost: ["2025-02-28"], gained: ["2025-03-01"] },
        ],
    },
    {
        device: "Asia/Tokyo",
        expected: [
            ...previousUtcDay("0:30"),
            ...previousUtcDay("1:30"),
            { parent: "31st 9:00", lost: ends, gained: starts },
            { parent: "1st 9:00", lost: starts, gained: seconds },
            { parent: "leap 9:00", lost: ["2025-02-28"], gained: ["2025-03-01"] },
        ],
    },
])("upgrading from $device to Caracas changes exactly these UTC days", ({ device, expected }) => {
    expect(new Set(differences(device, "America/Caracas"))).toStrictEqual(new Set(expected));
});

test("a skipped Santiago midnight shifts just one weekly landing", () => {
    const zone = namedZone("America/Santiago");
    if (!zone) {
        throw new Error("missing Santiago zone");
    }
    const start = new Date("2024-09-01T04:30:00Z");
    const gap = nextDateInZone(zone, start, RECURRING_TYPE.weekly, 1);
    expect(gap).toStrictEqual(new Date("2024-09-08T04:30:00Z"));
    if (!gap) {
        throw new Error("missing landing");
    }
    expect(nextDateInZone(zone, gap, RECURRING_TYPE.weekly, 1)).toStrictEqual(new Date("2024-09-15T03:30:00Z"));
});
