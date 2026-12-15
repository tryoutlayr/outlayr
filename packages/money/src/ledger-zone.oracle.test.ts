// Ledger filing and payday windows start at the first instant of a local date, even across clock changes.
// Intl's GMT labels supply offsets. Generated step functions expose the exact millisecond of each change.
// Cache eviction preserves answers. Wall times allow either side of a fold or gap within the limits below.
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { vi } from "vite-plus/test";

import {
    deviceOffset,
    fallbackZone,
    filedOn,
    fromWall,
    isoDay,
    ledgerZoneName,
    monthWindow,
    offsetTransitions,
    utcDayStart,
    utcOffsetOf,
    zoneCalendar,
    zoneOffsets,
} from "./ledger-zone";
import {
    DAY,
    EARLIEST,
    HOUR,
    clockReadings,
    filing,
    intlChanges,
    intlOffset,
    offsetOrNull,
    selection,
    storedOffset,
    wallInstants,
    windowOf,
} from "./ledger-zone-oracle-model";
import type { Change, Clock, Moment, WallTime, WindowHistory } from "./ledger-zone-oracle-model";

const decision = "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: ";
const zones = [
    "America/Santiago",
    "Asia/Beirut",
    "Asia/Amman",
    "Pacific/Apia",
    "Australia/Lord_Howe",
    "Asia/Kathmandu",
    "Europe/Madrid",
    "America/Caracas",
    "America/New_York",
    "Pacific/Kiritimati",
    "Pacific/Honolulu",
    "America/Adak",
    "UTC",
    "America/Havana",
    "Asia/Kolkata",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Europe/London",
    "Africa/Casablanca",
];
const zone = fc.constantFrom(...zones);
const instant = fc.integer({ min: EARLIEST, max: Date.UTC(2040, 0, 1) - 1 });
const campaign = { bases: 2, fixedSeeds: [1], runs: 40 };

type Draw<T> = T extends fc.Arbitrary<infer Value> ? Value : never;

type Observe = (checkpoint: string, value: unknown) => void;

function record(observe: Observe, read: () => unknown) {
    try {
        observe("return", read());
    } catch (error) {
        observe("threw", error instanceof Error ? error.message : String(error));
    }
}

const exact = (law: string) => (_plan: unknown, trace: readonly Observation[], expected: unknown) =>
    differs("return", law, trace, [{ checkpoint: "return", value: expected }]) ?? pass;

function offsets(name: string) {
    const offset = zoneOffsets(name);
    if (!offset) {
        throw new Error(`Rejected ${name}`);
    }
    return offset;
}

const midnightCases = [
    { zone: "America/Santiago", at: "2024-09-08T04:00Z", state: "skipped-midnight" },
    { zone: "Asia/Beirut", at: "2011-03-26T22:00Z", state: "skipped-midnight" },
    { zone: "Asia/Amman", at: "2011-10-27T22:00Z", state: "repeated-midnight" },
    { zone: "America/Havana", at: "2020-11-01T05:00Z", state: "repeated-midnight" },
    { zone: "Asia/Kathmandu", at: "1985-12-31T18:30Z", state: "skipped-midnight" },
];
const apia = Date.parse("2011-12-30T10:00Z");
const lordHowe = Date.parse("2020-04-04T15:00Z");

oracleProperty<Moment, ReturnType<typeof filing>>({
    id: "ledger-zone.filing",
    work: { ratio: 1 },
    owns: ["src/ledger-zone.ts#filedOn", "src/ledger-zone.ts#zoneCalendar", "src/ledger-zone.ts#dayStart"],
    law: {
        authority: `${decision}Filing uses the earliest instant of the local date and of its month's first date, including skipped and repeated midnights.`,
        statement:
            "For every moment in a ledger zone, filedOn returns those day and month openings and zoneCalendar returns the same instants as Dates with the local day of month.",
        limits: "Integer milliseconds in 1900–2039 in the sampled Intl zones. Openings within 18 hours of nominal midnight, offset changes at least a day apart.",
    },
    histories: {
        ...campaign,
        arbitrary: fc.record({ instant, zone }),
        states: ["skipped-midnight", "repeated-midnight", "skipped-date", "month-opens"],
        constructed: [
            ...midnightCases.map(({ zone: name, at, state }) => ({
                name,
                enters: [state],
                build: (base: Moment) => ({ zone: name, instant: Date.parse(at) + Math.abs(base.instant % HOUR) }),
            })),
            {
                name: "across the date line",
                enters: ["skipped-date"],
                build: () => ({ zone: "Pacific/Apia", instant: apia }),
            },
            {
                name: "month starts in a gap",
                enters: ["month-opens", "skipped-midnight"],
                build: () => ({ zone: "Asia/Amman", instant: Date.parse("2011-03-31T22:00Z") }),
            },
        ],
    },
    model: filing,
    reached: ({ instant: t, zone: name }, _trace, { day, result }) => [
        ...(day.skipped ? ["skipped-midnight"] : []),
        ...(day.repeated ? ["repeated-midnight"] : []),
        ...(intlOffset(name)(t) - intlOffset(name)(t - DAY) === DAY ? ["skipped-date"] : []),
        ...(result.filed.month === t ? ["month-opens"] : []),
    ],
    driver: ({ instant: t, zone: name }, observe) =>
        record(observe, () => {
            const offset = offsets(name);
            const filed = filedOn(t, offset);
            const calendar = zoneCalendar(offset)(new Date(t));
            return {
                filed,
                calendar: {
                    day: calendar.day.getTime(),
                    month: calendar.month.getTime(),
                    dayOfMonth: calendar.dayOfMonth,
                },
            };
        }),
    check: (plan, trace, expected) => exact("A1")(plan, trace, expected.result),
    calibrations: [
        {
            name: "choose the second midnight",
            law: "A1",
            history: { constructed: "Asia/Amman" },
            corrupt: ([entry]) => {
                const result = entry?.value as ReturnType<typeof filing>["result"];
                return [
                    {
                        checkpoint: "return",
                        value: { ...result, filed: { ...result.filed, day: result.filed.day + HOUR } },
                    },
                ];
            },
        },
    ],
});

const windowCases = [
    {
        name: "before Santiago's gap",
        zone: "America/Santiago",
        date: "2024-09-05",
        payday: 8,
        monthsAgo: 0,
        enters: ["skipped-midnight"],
    },
    {
        name: "on Santiago's payday",
        zone: "America/Santiago",
        date: "2024-09-08",
        payday: 8,
        monthsAgo: 0,
        enters: ["skipped-midnight", "on-payday"],
    },
    {
        name: "Havana repeats the first",
        zone: "America/Havana",
        date: "2020-11-01",
        payday: 0,
        monthsAgo: 0,
        enters: ["clamp-low", "repeated-midnight"],
    },
    ...[29, 30, 31].map((payday) => ({
        name: `February clamps ${payday}`,
        zone: "UTC",
        date: "2025-01-28",
        payday,
        monthsAgo: 11,
        enters: ["clamp-high", "earlier-year", "on-payday"],
    })),
];

oracleProperty<WindowHistory, ReturnType<typeof windowOf>>({
    id: "ledger-zone.month-window",
    owns: ["src/ledger-zone.ts#monthWindow", "src/ledger-zone.ts#dayStart"],
    law: {
        authority: `${decision}Payday is clamped to 1 through 28 so every month contains it. Count back N months from the most recent local payday including today.`,
        statement:
            "For every now, payday and N, monthWindow returns the first instants of the selected and next paydays as start and exclusive end, and the first and last included wall dates as YYYY-MM-DD.",
        limits: "The filing zones and instant range, integer payday 0 through 31 and 0 through 24 months back. A clamped payday past month end is impossible.",
    },
    histories: {
        ...campaign,
        arbitrary: fc.record({
            instant,
            zone,
            monthsAgo: fc.integer({ min: 0, max: 24 }),
            payday: fc.integer({ min: 0, max: 31 }),
        }),
        states: ["skipped-midnight", "repeated-midnight", "clamp-low", "clamp-high", "earlier-year", "on-payday"],
        constructed: windowCases.map(({ name, enters, date, ...fields }) => ({
            name,
            enters,
            build: (base: WindowHistory) => ({
                ...fields,
                instant: Date.parse(date) + 12 * HOUR + Math.abs(base.instant % HOUR),
            }),
        })),
    },
    model: windowOf,
    reached: ({ payday }, _trace, window) => [
        ...(window.skipped ? ["skipped-midnight"] : []),
        ...(window.repeated ? ["repeated-midnight"] : []),
        ...(payday < 1 ? ["clamp-low"] : []),
        ...(payday > 28 ? ["clamp-high"] : []),
        ...(window.crossesYear ? ["earlier-year"] : []),
        ...(window.onPayday ? ["on-payday"] : []),
    ],
    driver: ({ instant: t, zone: name, payday, monthsAgo }, observe) =>
        record(observe, () => monthWindow(t, offsets(name), payday, monthsAgo)),
    check: (plan, trace, expected) => exact("A2")(plan, trace, expected.result),
    calibrations: [
        {
            name: "treat today’s payday as still ahead",
            law: "A2",
            history: { constructed: "on Santiago's payday" },
            driver: ({ instant: t, zone: name, payday, monthsAgo }, observe) =>
                record(observe, () => monthWindow(t, offsets(name), payday, monthsAgo + 1)),
        },
    ],
});

const rejected = "Invalid/Ledger";
const name = fc.constantFrom(...zones, "Pacific/Chatham", rejected, null);
const moreZones = [...new Set([...zones, ...Intl.supportedValuesOf("timeZone")])];
const far = 8_000_000_000_000_000;
const named = { home: name, device: name, instant: fc.oneof(instant, fc.constantFrom(far, far + 1)) };
const names = fc.oneof(
    { weight: 1000, arbitrary: fc.record(named) },
    {
        weight: 1,
        arbitrary: fc.record({
            ...named,
            home: fc.oneof(name, fc.constant("pacific/chatham")),
            days: fc.integer({ min: 1, max: 8400 }),
            otherZones: fc.integer({ min: 0, max: 180 }),
        }),
    }
);
type Names = Draw<typeof names>;

function readings(plan: Names) {
    const { home, device, instant: t } = plan;
    const count = "days" in plan ? plan.days : 0;
    const more = "otherZones" in plan ? plan.otherZones : 0;
    const first = home === null && device === null ? 100 : 0;
    const others = moreZones.slice(first, first + more);
    if (home === rejected) {
        others.push(...others.map((z) => `${rejected}/${z}`));
    }
    const dates = Array.from({ length: count }, (_, i) => t - i * DAY);
    // Revisit the penultimate reading after inserting its neighbor.
    return { home, device, instant: t, names: [...others, ...others.slice(-2)], dates: [...dates, ...dates.slice(-2)] };
}

type Readings = ReturnType<typeof readings>;
// A rejected name reads as its own value, so an accepted zone whose offset is null cannot pass for one.
function expectedRead(setting: string | null, t: number) {
    if (setting === null) {
        return null;
    }
    return offsetOrNull(setting, t) ?? "rejected";
}

function expectedReadings({ home, device, instant: t, names: others, dates }: Readings) {
    const selected = selection(home, device, t);
    const read = selected.name === null ? undefined : intlOffset(selected.name);
    return {
        ...selected,
        home: expectedRead(home, t),
        device: expectedRead(device, t),
        others: others.map((z) => expectedRead(z, t)),
        daily: dates.map((d) => read?.(d) ?? null),
    };
}

oracleProperty<Names, ReturnType<typeof expectedReadings>, Readings>({
    id: "ledger-zone.zone-offsets",
    work: { ratio: 1 },
    owns: ["src/ledger-zone.ts#zoneOffsets", "src/ledger-zone.ts#ledgerZoneName"],
    law: {
        authority: `${decision}Intl determines the offset and whether a name is valid. Home takes precedence over the device.`,
        statement:
            "For every supplied name zoneOffsets returns null on rejection or the UTC offset in milliseconds at the instant's whole second, and ledgerZoneName returns the first accepted home or device name, otherwise null.",
        limits: "Sampled names, null settings and a rejected name. Integer milliseconds in 1900–2039 plus 8 quadrillion ms and its successor, with up to 8,400 daily readings backwards.",
    },
    histories: {
        ...campaign,
        arbitrary: names,
        fixed: [
            {
                name: "daily readings over 22 years",
                history: {
                    home: "pacific/chatham",
                    device: null,
                    instant: Date.UTC(2039, 0, 1),
                    days: 8194,
                    otherZones: 0,
                },
            },
            {
                name: "new names without a configured zone",
                history: { home: null, device: null, instant: 0, days: 1, otherZones: 180 },
            },
            { name: "many home zones", history: { home: "UTC", device: null, instant: 0, days: 1, otherZones: 65 } },
            {
                name: "invalid settings among valid ones",
                history: { home: rejected, device: "UTC", instant: 0, days: 1, otherZones: 70 },
            },
            {
                name: "day before Madrid changes at UTC midnight",
                history: {
                    home: "Europe/Madrid",
                    device: null,
                    instant: Date.UTC(1900, 11, 31),
                    days: 1,
                    otherZones: 0,
                },
            },
            {
                name: "distant steady day",
                history: { home: "UTC", device: null, instant: far, days: 1, otherZones: 0 },
            },
            { name: "following millisecond", history: { home: "UTC", device: null, instant: far + 1 } },
        ],
        states: ["home-wins", "device-wins", "no-zone", "seconds", "cut"],
        constructed: [
            {
                name: "successive zones and a return visit",
                enters: ["home-wins"],
                build: ({ instant: t }) => ({ home: "UTC", device: null, instant: t, days: 1, otherZones: 66 }),
            },
            ...zones.map((home) => ({
                name: home,
                enters: ["home-wins"],
                build: ({ instant: t }: Names) => ({
                    home,
                    device: home === "UTC" ? "Europe/Madrid" : "UTC",
                    instant: t,
                }),
            })),
            {
                name: "rejected home",
                enters: ["device-wins"],
                build: (base) => ({ ...base, home: rejected, device: "Asia/Kathmandu" }),
            },
            {
                name: "neither accepted",
                enters: ["no-zone"],
                build: (base) => ({ ...base, home: null, device: rejected }),
            },
            {
                name: "historical seconds",
                enters: ["seconds"],
                build: () => ({ home: "Asia/Kathmandu", device: "America/Caracas", instant: EARLIEST + 999 }),
            },
            ...[apia, lordHowe].flatMap((at, index) =>
                [-1, 0].map((delta) => ({
                    name: `cut ${at} plus ${delta}`,
                    enters: delta === 0 ? ["cut"] : ["home-wins"],
                    build: () => ({
                        instant: at + delta,
                        home: index === 0 ? "Pacific/Apia" : "Australia/Lord_Howe",
                        device: "UTC",
                    }),
                }))
            ),
        ],
    },
    resolve: readings,
    model: expectedReadings,
    reached: ({ instant: t, home }, _trace, result) => [
        ...(result.name === null ? ["no-zone"] : []),
        ...(result.name !== null && result.name === home ? ["home-wins"] : []),
        ...(result.name !== null && result.name !== home ? ["device-wins"] : []),
        ...([result.home, result.device].some((o) => typeof o === "number" && o % 60_000 !== 0) ? ["seconds"] : []),
        ...(result.name && intlOffset(result.name)(t) !== intlOffset(result.name)(t - 1) ? ["cut"] : []),
    ],
    driver: ({ home, device, instant: t, dates, names: others }, observe) =>
        record(observe, () => {
            const read = (value: string | null) => {
                if (value === null) {
                    return null;
                }
                const offsetAt = zoneOffsets(value);
                return offsetAt === null ? "rejected" : offsetAt(t);
            };
            const selected = ledgerZoneName(home, device);
            const daily = selected === null ? null : zoneOffsets(selected);
            return {
                home: read(home),
                device: read(device),
                name: selected,
                others: others.map(read),
                daily: dates.map((d) => daily?.(d) ?? null),
            };
        }),
    check: exact("A3"),
    calibrations: [
        {
            name: "prefer the mirrored device",
            law: "A3",
            history: { constructed: "America/Caracas" },
            corrupt: ([entry], plan) => [
                {
                    checkpoint: "return",
                    value: { ...(entry?.value as ReturnType<typeof selection>), name: plan.device },
                },
            ],
        },
    ],
});

const step = fc.record({ gap: fc.integer({ min: DAY, max: 90 * DAY }), offset: fc.integer() });
const ranges = fc.record({
    first: fc.integer({ min: EARLIEST - 3 * DAY, max: Date.UTC(2039, 0, 1) }),
    initial: fc.integer(),
    steps: fc.array(step, { maxLength: 6 }),
    from: fc.integer({ min: -2 * DAY, max: DAY }),
    to: fc.integer({ min: -DAY, max: 3 * DAY }),
    zone: fc.oneof({ weight: 9, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: zone }),
});
type RangeHistory = Draw<typeof ranges>;

function transitionPlan({ first, initial, steps, from, to, zone: real }: RangeHistory) {
    const changes: Change[] = [];
    let at = first;
    let before = initial;
    for (const { gap, offset } of steps) {
        if (before !== offset) {
            changes.push({ at, before });
        }
        at += gap;
        before = offset;
    }
    return { changes, final: before, zone: real, start: first + from, end: (real === null ? at : first) + to };
}

type Plan = ReturnType<typeof transitionPlan>;

function transitions({ changes, start, end, zone: real }: Plan) {
    const lower = Math.max(EARLIEST, start);
    return real === null
        ? changes.filter(({ at }) => at > lower && at <= end)
        : intlChanges(intlOffset(real), lower, end);
}

function scan({ changes, final, zone: real, start, end }: Plan) {
    const rule = real === null ? (t: number) => changes.find(({ at }) => at > t)?.before ?? final : offsets(real);
    const fresh = (t: number) => rule(t);
    const first = offsetTransitions(fresh, start, end);
    return [first, offsetTransitions(fresh, start, end)];
}

const daily = [
    { gap: DAY, offset: 42 },
    { gap: DAY, offset: -19 },
    { gap: DAY, offset: 0 },
];
const edges = { initial: 0, steps: daily, zone: null, from: 0, to: -DAY };
oracleProperty<RangeHistory, Change[], Plan>({
    id: "ledger-zone.offset-transitions",
    work: { ratio: 1 },
    owns: ["src/ledger-zone.ts#offsetTransitions", "src/ledger-zone.ts#firstOffsetChange"],
    law: {
        authority: `${decision}Report changes strictly after both start and 1900-01-01T00:00Z, up to and including end, for offsets changing at least a day apart.`,
        statement:
            "For every such interval offsetTransitions returns all changes in order with the first millisecond of the new offset as at and the replaced offset as before, including on a second read.",
        limits: "Generated steps use signed 32-bit offsets, up to six changes 1–90 days apart around 1900–2039. Real Intl zones use intervals of up to five days.",
    },
    histories: {
        ...campaign,
        arbitrary: ranges,
        states: ["at-start", "at-end", "before-1900", "one-day-apart", "empty", "real-cut", "year-boundary"],
        constructed: [
            {
                name: "daily changes spanning New Year",
                enters: ["at-start", "at-end", "one-day-apart", "year-boundary"],
                build: () => ({ ...edges, first: Date.UTC(2023, 11, 31) }),
            },
            {
                name: "scan floor",
                enters: ["before-1900", "at-end"],
                build: () => ({ ...edges, first: EARLIEST - DAY, from: -1 }),
            },
            {
                name: "empty interval",
                enters: ["empty"],
                build: ({ first }) => ({ ...edges, first, steps: [], to: 0 }),
            },
            {
                name: "Apia jumps a date",
                enters: ["real-cut", "at-end"],
                build: () => ({ ...edges, zone: "Pacific/Apia", first: apia, from: -1, to: 0, steps: [] }),
            },
            {
                name: "Lord Howe changes half an hour",
                enters: ["real-cut"],
                build: () => ({
                    ...edges,
                    zone: "Australia/Lord_Howe",
                    first: lordHowe,
                    from: -DAY,
                    to: DAY,
                    steps: [],
                }),
            },
        ],
    },
    resolve: transitionPlan,
    model: transitions,
    reached: ({ start, end, changes, zone: real }, _trace, expected) => [
        ...(changes.some(({ at }) => at === start) && real === null ? ["at-start"] : []),
        ...(expected.some(({ at }) => at === end) ? ["at-end"] : []),
        ...(start < EARLIEST && changes.some(({ at }) => at <= EARLIEST && at > start) && real === null
            ? ["before-1900"]
            : []),
        ...(expected.some(({ at }, i) => expected[i - 1]?.at === at - DAY) ? ["one-day-apart"] : []),
        ...(start >= end ? ["empty"] : []),
        ...(real !== null && expected.length > 0 ? ["real-cut"] : []),
        ...(expected.some(({ at }) => new Date(at).getUTCFullYear() !== new Date(at - 1).getUTCFullYear())
            ? ["year-boundary"]
            : []),
    ],
    driver: (plan, observe) => record(observe, () => scan(plan)),
    check: (plan, trace, expected) => exact("A4")(plan, trace, [expected, expected]),
    calibrations: [
        {
            name: "drop the change exactly at end",
            law: "A4",
            history: { constructed: "daily changes spanning New Year" },
            corrupt: ([entry]) => [
                { checkpoint: "return", value: ((entry?.value ?? []) as Change[][]).map((rows) => rows.slice(0, -1)) },
            ],
        },
    ],
});

const storedFields = {
    day: instant,
    hint: fc.option(fc.integer({ min: -DAY + 1, max: DAY - 1 }), { nil: undefined }),
    empty: fc.boolean(),
    sample: instant,
};
const days = fc.oneof(
    { weight: 20, arbitrary: fc.record(storedFields) },
    { weight: 1, arbitrary: fc.record({ ...storedFields, count: fc.integer({ min: 1, max: 300 }) }) }
);
type Stored = Draw<typeof days>;
function storedDays(plan: Stored) {
    const daysInSeries = Array.from({ length: "count" in plan ? plan.count : 0 }, (_, i) => plan.day + i * 60_000);
    return { ...plan, series: [...daysInSeries, ...daysInSeries.slice(-2)] };
}
type StoredDays = ReturnType<typeof storedDays>;
function stored({ day, hint, empty, series }: StoredDays) {
    const fallback = empty ? 0 : storedOffset(day);
    return {
        offset: storedOffset(day, hint),
        fallback: [fallback, fallback],
        series: series.map((d) => storedOffset(d)),
    };
}
const boundary = (day: number) => new Date(day).setUTCHours(10, 0, 0, 0);

oracleProperty<Stored, ReturnType<typeof stored>, StoredDays>({
    id: "ledger-zone.stored-day",
    work: { ratio: 1 },
    owns: ["src/ledger-zone.ts#utcOffsetOf", "src/ledger-zone.ts#fallbackZone", "src/ledger-zone.ts#fixedOffset"],
    law: {
        authority: `${decision}A hint selecting either adjacent midnight wins. Otherwise use west through 10 hours after UTC midnight and east thereafter, from UTC−10 through UTC+14.`,
        statement:
            "For every stored calendar day utcOffsetOf returns the selected offset to local midnight and fallbackZone fixes the newest day's unhinted offset at every instant, or zero for no day.",
        limits: "Integer millisecond days and samples in 1900–2039, hints within one day. Function identity and eviction are outside the return-value law.",
    },
    histories: {
        ...campaign,
        runs: 100,
        arbitrary: days,
        fixed: [
            {
                name: "successive ledgers with distinct offsets",
                history: { day: 0, empty: false, hint: undefined, sample: DAY, count: 258 },
            },
        ],
        states: ["before-ten", "ten", "after-ten", "hint-plus-14", "hint-west", "invalid-hint", "empty-ledger"],
        constructed: [
            {
                name: "successive stored offsets and a return visit",
                enters: ["ten"],
                build: ({ sample }) => ({ day: 10 * HOUR, empty: false, hint: undefined, sample, count: 258 }),
            },
            ...["before-ten", "ten", "after-ten"].map((state, index) => ({
                name: state,
                enters: [state],
                build: (base: Stored) => ({
                    ...base,
                    day: boundary(base.day) + index - 1,
                    empty: false,
                    hint: undefined,
                }),
            })),
            {
                name: "Kiritimati",
                enters: ["hint-plus-14"],
                build: (base) => ({ ...base, day: boundary(base.day), hint: 14 * HOUR, empty: false }),
            },
            {
                name: "west of Honolulu",
                enters: ["hint-west"],
                build: (base) => ({ ...base, day: boundary(base.day) + HOUR, hint: -11 * HOUR, empty: false }),
            },
            {
                name: "wrong by a millisecond",
                enters: ["invalid-hint", "empty-ledger"],
                build: (base) => ({ ...base, day: boundary(base.day), hint: 14 * HOUR - 1, empty: true }),
            },
        ],
    },
    resolve: storedDays,
    model: stored,
    reached: ({ day, hint, empty }, _trace, { offset }) => [
        ...(day === boundary(day) - 1 ? ["before-ten"] : []),
        ...(day === boundary(day) ? ["ten"] : []),
        ...(day === boundary(day) + 1 ? ["after-ten"] : []),
        ...(hint === 14 * HOUR && offset === hint ? ["hint-plus-14"] : []),
        ...(hint === offset && offset < -10 * HOUR ? ["hint-west"] : []),
        ...(hint !== undefined && offset !== hint ? ["invalid-hint"] : []),
        ...(empty ? ["empty-ledger"] : []),
    ],
    driver: ({ day, hint, empty, sample, series }, observe) =>
        record(observe, () => {
            const fallback = fallbackZone(empty ? undefined : day);
            return {
                offset: utcOffsetOf(day, hint),
                fallback: [fallback(day), fallback(sample)],
                series: series.map((d) => fallbackZone(d)(sample)),
            };
        }),
    check: exact("A5"),
    calibrations: [
        {
            name: "ignore the date-line hint",
            law: "A5",
            history: { constructed: "Kiritimati" },
            corrupt: ([entry], { day }) => [
                {
                    checkpoint: "return",
                    value: { ...(entry?.value as ReturnType<typeof stored>), offset: utcOffsetOf(day) },
                },
            ],
        },
    ],
});

const capacities = { fixed: 256, zone: 64, day: 8192 } as const;
interface Cache {
    kind: keyof typeof capacities;
    capacity: number;
}
const caches: Cache[] = (["fixed", "zone", "day"] as const).map((kind) => ({ kind, capacity: capacities[kind] }));
const epoch = Date.UTC(2000, 0, 1);
const steadyZone = "Asia/Kolkata";
const neighborZone = "Asia/Tokyo";

function cacheZone(index: number) {
    const value = moreZones[index];
    if (!value) {
        throw new Error(`Missing zone at index ${index}`);
    }
    return value;
}

function expectedCache({ kind, capacity }: Cache) {
    const offset = (index: number) => {
        if (kind === "fixed") {
            return index * 60_000;
        }
        return kind === "day" ? intlOffset(steadyZone)(epoch + index * DAY) : intlOffset(cacheZone(index))(epoch);
    };
    const neighbor = kind === "day" ? { offset: intlOffset(neighborZone)(epoch), reused: true } : null;
    const earlier = Array.from({ length: capacity - 1 }, (_, i) => offset(i));
    return {
        cold: { offset: offset(0), reused: false },
        full: { offset: offset(0), reused: true },
        neighborFull: neighbor,
        overflow: { offset: offset(capacity), reused: false },
        neighborOverflow: neighbor,
        earlier: { hits: [] as number[], offsets: earlier },
        refill: { offset: offset(capacity), reused: true },
        last: { offset: offset(capacity - 1), reused: false },
    };
}

interface Read {
    offset: number | undefined;
    reused: boolean;
}

// Revisiting every earlier key but the last fills the cache back to capacity, so the refill must still hit.
function sampleCache({ capacity }: Cache, read: (index: number) => Read, neighbor?: () => Read) {
    const cold = read(0);
    for (let i = 1; i < capacity; i += 1) {
        read(i);
    }
    const full = read(0);
    const neighborFull = neighbor?.() ?? null;
    const overflow = read(capacity);
    const neighborOverflow = neighbor?.() ?? null;
    const revisits = Array.from({ length: capacity - 1 }, (_, i) => read(i));
    const earlier = {
        hits: revisits.flatMap(({ reused }, i) => (reused ? [i] : [])),
        offsets: revisits.map(({ offset }) => offset),
    };
    const refill = read(capacity);
    return { cold, full, neighborFull, overflow, neighborOverflow, earlier, refill, last: read(capacity - 1) };
}

function probeCache(plan: Cache, ledger: typeof import("./ledger-zone")) {
    if (plan.kind === "day") {
        using parts = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
        const timed = (read: ((at: number) => number) | null, at: number) => {
            const before = parts.mock.calls.length;
            const offset = read?.(at);
            return { offset, reused: parts.mock.calls.length === before };
        };
        const neighbor = ledger.zoneOffsets(neighborZone);
        timed(neighbor, epoch);
        const read = ledger.zoneOffsets(steadyZone);
        return sampleCache(
            plan,
            (i) => timed(read, epoch + i * DAY),
            () => timed(neighbor, epoch)
        );
    }
    const previous = new Map<number, ReturnType<typeof zoneOffsets>>();
    return sampleCache(plan, (i) => {
        const fn = plan.kind === "fixed" ? ledger.fixedOffset(i * 60_000) : ledger.zoneOffsets(cacheZone(i));
        const reused = previous.get(i) === fn;
        previous.set(i, fn);
        return { offset: fn?.(epoch), reused };
    });
}

oracleProperty<Cache, ReturnType<typeof expectedCache>>({
    id: "ledger-zone.cache-bounds",
    owns: ["src/ledger-zone.ts#fixedOffset", "src/ledger-zone.ts#zoneOffsets"],
    law: {
        authority: `${decision}The caches hold at most 256 fixed offsets, 64 zones and 8192 days per zone, clearing on overflow without changing answers.`,
        statement:
            "At capacity a repeated offset or zone reuses its function and a steady day needs no Intl read. The next distinct key clears every prior entry of that cache, and only that cache, with equally accurate answers.",
        limits: "One fill and refill per cache from an empty module, using distinct minute offsets, Intl names and steady Kolkata days from 2000, with one Tokyo day cached alongside.",
    },
    histories: { enumerated: caches, states: Object.keys(capacities) },
    label: ({ kind }) => kind,
    model: expectedCache,
    reached: ({ kind }) => [kind],
    driver: async (plan, observe) => {
        vi.resetModules();
        const ledger = await import("./ledger-zone");
        record(observe, () => probeCache(plan, ledger));
    },
    check: exact("D1"),
    calibrations: [
        {
            name: "retain an earlier entry across overflow",
            law: "D1",
            history: { enumerated: 0 },
            corrupt: ([entry]) => {
                const result = entry?.value as ReturnType<typeof expectedCache>;
                return [{ checkpoint: "return", value: { ...result, earlier: { ...result.earlier, hits: [0] } } }];
            },
        },
    ],
});

const wallZones = fc.constantFrom(
    "America/New_York",
    "America/Santiago",
    "Australia/Lord_Howe",
    "Pacific/Apia",
    "Pacific/Kiritimati",
    "Asia/Amman",
    "Europe/London",
    "America/Caracas",
    "Asia/Kolkata",
    "Pacific/Chatham",
    "America/St_Johns",
    "Antarctica/Troll",
    "Africa/Casablanca",
    "Asia/Tehran"
);
const wallCases = [
    { zone: "America/New_York", start: "2024-03-10T02:00Z", length: HOUR, state: "skipped" },
    { zone: "America/New_York", start: "2024-11-03T01:00Z", length: HOUR, state: "repeated" },
    { zone: "Australia/Lord_Howe", start: "2020-10-04T02:00Z", length: HOUR / 2, state: "skipped" },
    { zone: "Australia/Lord_Howe", start: "2020-04-05T01:30Z", length: HOUR / 2, state: "repeated" },
    { zone: "Pacific/Apia", start: "2011-12-30T00:00Z", length: DAY, state: "skipped" },
];

oracleProperty<WallTime, ReturnType<typeof wallInstants>>({
    id: "ledger-zone.from-wall",
    owns: ["src/ledger-zone.ts#fromWall", "src/ledger-zone.ts#zoneOffsets"],
    law: {
        authority: `${decision}A unique wall time maps to its instant, a repeated one to either instant, and a skipped one to a clock reading off by exactly the jump.`,
        statement:
            "For every wall time, fromWall returns an instant showing that time whenever possible, allowing either occurrence in a fold and either direction by exactly the jump in a gap.",
        limits: "Integer wall milliseconds in 14 IANA zones in 1990–2030, with at most one change within a day either side of the wall time.",
    },
    histories: {
        ...campaign,
        arbitrary: fc.record({
            wallMs: fc.integer({ min: Date.UTC(1990, 0, 1), max: Date.UTC(2031, 0, 1) - 1 }),
            zone: wallZones,
        }),
        states: ["unique", "repeated", "skipped"],
        constructed: wallCases.flatMap(({ zone: timeZone, start, length, state }) => [
            {
                name: `${timeZone} ${state}`,
                enters: [state],
                build: ({ wallMs }: WallTime) => ({ zone: timeZone, wallMs: Date.parse(start) + (wallMs % length) }),
            },
            ...[-1, 0, length - 1, length].map((delta) => ({
                name: `${timeZone} ${state} plus ${delta}`,
                enters: [delta < 0 || delta === length ? "unique" : state],
                build: () => ({ zone: timeZone, wallMs: Date.parse(start) + delta }),
            })),
        ]),
    },
    model: wallInstants,
    reached: (_plan, _trace, { count }) => {
        if (count === 0) {
            return ["skipped"];
        }
        return [count === 1 ? "unique" : "repeated"];
    },
    driver: ({ wallMs, zone: timeZone }, observe) => record(observe, () => fromWall(wallMs, offsets(timeZone))),
    check: (_plan, [entry], { allowed }) =>
        entry?.checkpoint === "return" && typeof entry.value === "number" && allowed.includes(entry.value)
            ? pass
            : violation("return", "instant outside the allowed wall readings", "D2", {
                  actual: entry,
                  expected: allowed,
              }),
    calibrations: [
        {
            name: "assume every gap lasts an hour",
            law: "D2",
            history: { constructed: "Australia/Lord_Howe skipped" },
            driver: ({ wallMs }, observe) => observe("return", wallMs - 10.5 * HOUR + HOUR / 2),
        },
    ],
});

oracleProperty<Clock, ReturnType<typeof clockReadings>>({
    id: "ledger-zone.clock-readings",
    owns: ["src/ledger-zone.ts#isoDay", "src/ledger-zone.ts#utcDayStart", "src/ledger-zone.ts#deviceOffset"],
    law: {
        authority: `${decision}isoDay shows the offset clock's YYYY-MM-DD, utcDayStart gives the UTC midnight at or before the instant even before 1970, and deviceOffset gives the device's east-positive offset in milliseconds.`,
        statement:
            "For every instant and offset the wall date follows the shifted clock, UTC midnight never rounds forward, and the device offset follows its zone at that instant.",
        limits: "Integer milliseconds in 1900–2039 with shifts up to a day either way. Device offsets use the sampled zones from 1970 onward to exclude sub-minute local mean time.",
    },
    histories: {
        ...campaign,
        arbitrary: fc.record({ instant, zone, offsetMs: fc.integer({ min: -DAY, max: DAY }) }),
        states: ["pre-epoch", "midnight", "previous-date", "next-date", "west", "east", "device-change"],
        constructed: [
            {
                name: "last millisecond before the epoch",
                enters: ["pre-epoch", "next-date"],
                build: (base) => ({ ...base, instant: -1, offsetMs: 1 }),
            },
            {
                name: "midnight west of UTC",
                enters: ["midnight", "previous-date", "west"],
                build: () => ({ instant: 0, offsetMs: -1, zone: "America/Caracas" }),
            },
            {
                name: "Lord Howe after the fold",
                enters: ["east", "device-change"],
                build: (base) => ({ ...base, instant: lordHowe, zone: "Australia/Lord_Howe" }),
            },
            {
                name: "Lord Howe before the fold",
                enters: ["east"],
                build: (base) => ({ ...base, instant: lordHowe - 1, zone: "Australia/Lord_Howe" }),
            },
        ],
    },
    model: clockReadings,
    reached: ({ instant: t, zone: timeZone }, _trace, { day, midnight, device }) => {
        const utc = new Date(t).toISOString().slice(0, 10);
        return [
            ...(t < 0 ? ["pre-epoch"] : []),
            ...(t === midnight ? ["midnight"] : []),
            ...(day < utc ? ["previous-date"] : []),
            ...(day > utc ? ["next-date"] : []),
            ...(device !== null && device < 0 ? ["west"] : []),
            ...(device !== null && device > 0 ? ["east"] : []),
            ...(t > 0 && device !== intlOffset(timeZone)(t - 1) ? ["device-change"] : []),
        ];
    },
    driver: ({ instant: t, offsetMs, zone: timeZone }, observe) => {
        const before = process.env.TZ;
        process.env.TZ = timeZone;
        try {
            record(observe, () => {
                const device = t < 0 ? null : deviceOffset(t);
                return {
                    day: isoDay(t, offsetMs),
                    midnight: utcDayStart(t),
                    device: device === 0 ? 0 : device,
                };
            });
        } finally {
            if (before === undefined) {
                delete process.env.TZ;
            } else {
                process.env.TZ = before;
            }
        }
    },
    check: exact("D3"),
    calibrations: [
        {
            name: "round a negative instant toward the epoch",
            law: "D3",
            history: { constructed: "last millisecond before the epoch" },
            corrupt: ([entry]) => [
                { checkpoint: "return", value: { ...(entry?.value as ReturnType<typeof clockReadings>), midnight: 0 } },
            ],
        },
    ],
});
