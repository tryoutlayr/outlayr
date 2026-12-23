import { DEVICE_ZONE, namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { LAST_DAY } from "./payday";
import { detectPaydays } from "./payday-detect";
import type { IncomeEntry } from "./payday-detect";

const day = (iso: string, hour = 9) => {
    const [year = 0, month = 1, date = 1] = iso.split("-").map(Number);
    return new Date(year, month - 1, date, hour);
};

const paid = (iso: string, over: Partial<IncomeEntry> = {}): IncomeEntry => ({
    accountId: "checking",
    amount: 1200,
    categoryId: "pay",
    categoryPreset: "Paycheck",
    currency: "USD",
    date: day(iso),
    feeForId: null,
    note: "Acme Payroll",
    onceRecurring: false,
    recurringType: 0,
    transferId: null,
    ...over,
});

const detect = (dates: readonly string[], now: string, over: Partial<IncomeEntry> = {}) =>
    detectPaydays(
        dates.map((date) => paid(date, over)),
        day(now),
        DEVICE_ZONE
    );

describe("detectPaydays", () => {
    it.each([
        {
            dates: ["2026-11-30", "2026-12-15"],
            name: "15th and last day from two deposits",
            next: "2026-12-31",
            pattern: { days: [15, LAST_DAY], kind: "twice" },
        },
        {
            // Nov 15 and Jan 31 are Sundays, so that pay came on the Friday before.
            dates: ["2026-11-13", "2026-11-30", "2026-12-15", "2026-12-31", "2027-01-15", "2027-01-29"],
            name: "15th and last day through weekend shifts",
            next: "2027-02-15",
            now: "2027-02-03",
            pattern: { days: [15, LAST_DAY], kind: "twice" },
        },
        {
            dates: ["2026-12-01", "2026-12-15"],
            name: "1st and 15th over a two-week reading of the same gap",
            next: "2027-01-01",
            pattern: { days: [1, 15], kind: "twice" },
        },
        {
            dates: ["2026-12-04", "2026-12-18"],
            name: "every two weeks from two Fridays",
            next: "2027-01-01",
            pattern: { kind: "fortnightly", weekday: 5 },
        },
        {
            dates: ["2026-11-06", "2026-11-20", "2026-12-04", "2026-12-18"],
            name: "every two weeks, not twice a month",
            next: "2027-01-01",
            pattern: { kind: "fortnightly", weekday: 5 },
        },
        {
            dates: ["2026-12-07", "2026-12-12", "2026-12-19"],
            name: "every Saturday when the first came on the Monday after",
            next: "2026-12-26",
            pattern: { kind: "weekly", weekday: 6 },
        },
        {
            dates: ["2026-12-04", "2026-12-11", "2026-12-18"],
            name: "every week",
            next: "2026-12-25",
            pattern: { kind: "weekly", weekday: 5 },
        },
        {
            dates: ["2026-09-30", "2026-10-31", "2026-11-30"],
            name: "the last day across short and long months",
            next: "2026-12-31",
            pattern: { day: LAST_DAY, kind: "monthly" },
        },
        {
            dates: ["2026-10-05", "2026-11-05", "2026-12-05"],
            name: "a day of the month",
            next: "2027-01-05",
            pattern: { day: 5, kind: "monthly" },
        },
    ])("finds $name", ({ dates, next, now = "2026-12-23", pattern }) => {
        const [found] = detect(dates, now);
        expect(found).toMatchObject({ next: day(next, 0), pattern });
    });

    it("never suggests a payday that already arrived early", () => {
        // Jan 31 is a Sunday paid on Friday the 29th, and today is still the 29th.
        const [found] = detect(["2026-12-15", "2026-12-31", "2027-01-15", "2027-01-29"], "2027-01-29");
        expect(found?.next).toStrictEqual(day("2027-02-15", 0));
    });

    it.each([
        { dates: ["2026-12-04", "2026-12-11"], name: "two deposits a week apart" },
        { dates: ["2026-08-15", "2026-08-31", "2026-09-15"], name: "pay that stopped months ago" },
        { dates: ["2026-10-02", "2026-10-09", "2026-10-28", "2026-11-19", "2026-12-04"], name: "irregular deposits" },
        {
            dates: ["2026-10-02", "2026-10-09", "2026-11-19", "2026-12-04"],
            name: "a rhythm only the last two of many share",
        },
    ])("stays quiet about $name", ({ dates }) => {
        expect(detect(dates, "2026-12-23")).toStrictEqual([]);
    });

    it("needs a third deposit when the amounts differ", () => {
        const uneven = (dates: readonly [string, number][]) =>
            detectPaydays(
                dates.map(([date, amount]) => paid(date, { amount })),
                day("2026-12-23"),
                DEVICE_ZONE
            );
        expect(
            uneven([
                ["2026-11-30", 1200],
                ["2026-12-15", 1500],
            ])
        ).toStrictEqual([]);
        expect(
            uneven([
                ["2026-11-15", 1300],
                ["2026-11-30", 1200],
                ["2026-12-15", 1500],
            ])
        ).toMatchObject([{ count: 3, latest: { amount: 1500 }, steady: false }]);
    });

    it("ignores money that repeats without being pay", () => {
        const dates = ["2026-10-31", "2026-11-30"];
        expect(detect(dates, "2026-12-23", { categoryPreset: "Interest" })).toStrictEqual([]);
        expect(detect(dates, "2026-12-23", { transferId: "transfer" })).toStrictEqual([]);
        expect(detect(dates, "2026-12-23", { onceRecurring: true })).toStrictEqual([]);
    });

    it("falls back to the Paycheck category when every name differs", () => {
        const found = detectPaydays(
            [paid("2026-10-31", { note: "Salary October" }), paid("2026-11-30", { note: "Salary November" })],
            day("2026-12-23"),
            DEVICE_ZONE
        );
        expect(found).toMatchObject([{ key: "#pay|USD", pattern: { day: LAST_DAY, kind: "monthly" } }]);
    });

    it("keeps a name that was once scheduled out of the Paycheck fallback", () => {
        const entries = [
            paid("2026-11-30", { categoryId: "business", categoryPreset: null, onceRecurring: true }),
            paid("2026-12-15"),
            paid("2026-12-31"),
        ];
        expect(detectPaydays(entries, day("2027-01-02"), DEVICE_ZONE)).toStrictEqual([]);
    });

    it("does not offer dismissed income again through the Paycheck fallback", () => {
        const entries = [paid("2026-10-31"), paid("2026-11-30"), paid("2026-12-31", { note: "Acme December" })];
        const [offered] = detectPaydays(entries, day("2027-01-01"), DEVICE_ZONE);
        const dismissed = new Set([offered?.key ?? ""]);
        for (const now of ["2027-01-01", "2027-01-17"]) {
            expect(detectPaydays(entries, day(now), DEVICE_ZONE, dismissed)).toStrictEqual([]);
        }
    });

    it("does not offer a dismissed mix of names again under one of them", () => {
        const mixed = [paid("2026-10-31", { note: "October pay" }), paid("2026-11-30", { note: "November pay" })];
        const [offered] = detectPaydays(mixed, day("2026-12-05"), DEVICE_ZONE);
        const later = [...mixed, paid("2026-12-31", { note: "November pay" })];
        expect(offered?.key).toBe("#pay|USD");
        expect(detectPaydays(later, day("2027-01-05"), DEVICE_ZONE, new Set(offered?.dismisses))).toStrictEqual([]);
    });

    it("only claims one amount and one account when every deposit shares them", () => {
        const entries = [paid("2026-11-30", { accountId: "old" }), paid("2026-12-15", { amount: 1210 })];
        const [payday] = detectPaydays(entries, day("2026-12-20"), DEVICE_ZONE);
        expect(payday).toMatchObject({ sameAccount: false, steady: false });
    });

    it("puts the main job before a smaller one", () => {
        const found = detectPaydays(
            [
                ...["2026-10-05", "2026-11-05", "2026-12-05"].map((date) =>
                    paid(date, { amount: 200, note: "Tutoring" })
                ),
                ...["2026-11-30", "2026-12-15"].map((date) => paid(date)),
            ],
            day("2026-12-23"),
            DEVICE_ZONE
        );
        expect(found.map(({ key }) => key)).toStrictEqual(["acme payroll|USD", "tutoring|USD"]);
    });

    it("reads days in the ledger's zone and across a clock change", () => {
        const zone = namedZone("America/New_York");
        if (zone === null) {
            throw new Error("The zone is missing");
        }
        // Each is late evening in New York and already the next day in UTC. Clocks go back on Nov 1.
        const found = detectPaydays(
            ["2026-10-24T02:30:00Z", "2026-11-07T03:30:00Z", "2026-11-21T03:30:00Z"].map((date) =>
                paid("2026-01-01", { date: new Date(date) })
            ),
            new Date("2026-11-25T17:00:00Z"),
            zone
        );
        expect(found).toMatchObject([
            { next: new Date("2026-12-04T05:00:00Z"), pattern: { kind: "fortnightly", weekday: 5 } },
        ]);
    });
});
