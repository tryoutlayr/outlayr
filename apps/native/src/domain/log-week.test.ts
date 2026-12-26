import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { logWeek } from "./log-week";

const zoneOf = (name: string) => {
    const zone = namedZone(name);
    expect.assert(zone);
    return zone;
};

const at = (iso: string): number => new Date(iso).getTime();
const row = (date: number, amount: number, categoryId: string | null = "food") => ({ amount, categoryId, date });

describe("logWeek week bounds", () => {
    const now = at("2026-12-23T15:00:00Z");

    it("starts the week on Sunday or Monday from the app's firstWeekday", () => {
        const utc = zoneOf("UTC");
        const sunday = logWeek(now, utc, 1, []);
        expect(sunday.start).toBe(at("2026-12-20T00:00:00Z"));
        expect(sunday.end).toBe(at("2026-12-27T00:00:00Z"));
        expect(sunday.days.map((day) => day.start)).toStrictEqual([
            at("2026-12-20T00:00:00Z"),
            at("2026-12-21T00:00:00Z"),
            at("2026-12-22T00:00:00Z"),
            at("2026-12-23T00:00:00Z"),
            at("2026-12-24T00:00:00Z"),
            at("2026-12-25T00:00:00Z"),
            at("2026-12-26T00:00:00Z"),
        ]);

        const monday = logWeek(now, utc, 2, []);
        expect(monday.start).toBe(at("2026-12-21T00:00:00Z"));
        expect(monday.end).toBe(at("2026-12-28T00:00:00Z"));
        expect(monday.days[0]?.start).toBe(at("2026-12-21T00:00:00Z"));
        expect(monday.days[6]?.start).toBe(at("2026-12-27T00:00:00Z"));
    });

    it("includes the start instant and excludes the end instant", () => {
        const utc = zoneOf("UTC");
        const start = at("2026-12-20T00:00:00Z");
        const end = at("2026-12-27T00:00:00Z");
        const result = logWeek(now, utc, 1, [
            row(start - 1, -50, "before"),
            row(start, -10, "start"),
            row(end - 1, -20, "last"),
            row(end, -100, "end"),
        ]);

        expect(result.spent).toBe(30);
        expect(result.days[0]?.entries).toBe(1);
        expect(result.days[6]?.entries).toBe(1);
        expect([...result.categoryTotals]).toStrictEqual([
            ["start", 10],
            ["last", 20],
        ]);
    });

    it("files entries by the ledger zone's local day, not the UTC day", () => {
        const losAngeles = zoneOf("America/Los_Angeles");
        // 2026-12-23T04:00Z is still Tuesday 20:00 in Los Angeles, in the week that starts Sunday 20 December.
        const result = logWeek(at("2026-12-23T04:00:00Z"), losAngeles, 1, [
            row(at("2026-12-20T07:30:00Z"), -5, "sundayLate"), // Saturday 23:30 PST, before the week
            row(at("2026-12-20T08:00:00Z"), -7, "sundayStart"), // Sunday 00:00 PST, first instant
            row(at("2026-12-23T07:30:00Z"), -11, "tuesdayLate"), // Tuesday 23:30 PST
        ]);

        expect(result.start).toBe(at("2026-12-20T08:00:00Z"));
        expect(result.end).toBe(at("2026-12-27T08:00:00Z"));
        expect(result.days[0]).toStrictEqual({
            entries: 1,
            firstExpenseCategoryId: "sundayStart",
            start: result.start,
        });
        expect(result.days[2]).toStrictEqual({
            entries: 1,
            firstExpenseCategoryId: "tuesdayLate",
            start: at("2026-12-22T08:00:00Z"),
        });
        expect(result.spent).toBe(18);
    });
});

describe("logWeek daylight saving", () => {
    const newYork = zoneOf("America/New_York");

    it("gives each day its own midnight across spring forward", () => {
        // DST starts Sunday 8 March 2026 at 02:00.
        const result = logWeek(at("2026-03-10T12:00:00Z"), newYork, 1, [
            row(at("2026-03-08T06:30:00Z"), -5, "beforeJump"), // 01:30 EST Sunday
            row(at("2026-03-08T07:30:00Z"), -6, "afterJump"), // 03:30 EDT Sunday
            row(at("2026-03-09T03:59:00Z"), -7, "lateSunday"), // 23:59 EDT Sunday
            row(at("2026-03-09T04:00:00Z"), -8, "monday"), // 00:00 EDT Monday
        ]);

        expect(result.start).toBe(at("2026-03-08T05:00:00Z"));
        expect(result.end).toBe(at("2026-03-15T04:00:00Z"));
        expect(result.days.map((day) => day.start)).toStrictEqual([
            at("2026-03-08T05:00:00Z"),
            at("2026-03-09T04:00:00Z"),
            at("2026-03-10T04:00:00Z"),
            at("2026-03-11T04:00:00Z"),
            at("2026-03-12T04:00:00Z"),
            at("2026-03-13T04:00:00Z"),
            at("2026-03-14T04:00:00Z"),
        ]);
        expect(result.days[0]?.entries).toBe(3);
        expect(result.days[1]?.entries).toBe(1);
        expect(result.spent).toBe(26);
    });

    it("keeps both occurrences of the repeated fall hour on the same local day", () => {
        // DST ends Sunday 1 November 2026 at 02:00, repeating 01:00 to 02:00.
        const result = logWeek(at("2026-11-04T12:00:00Z"), newYork, 1, [
            row(at("2026-11-01T05:30:00Z"), -5, "firstOneThirty"), // 01:30 EDT Sunday
            row(at("2026-11-01T06:30:00Z"), -6, "secondOneThirty"), // 01:30 EST Sunday
            row(at("2026-11-02T04:59:00Z"), -7, "lateSunday"), // 23:59 EST Sunday
            row(at("2026-11-02T05:00:00Z"), -8, "monday"), // 00:00 EST Monday
        ]);

        expect(result.start).toBe(at("2026-11-01T04:00:00Z"));
        expect(result.end).toBe(at("2026-11-08T05:00:00Z"));
        expect(result.days[0]?.start).toBe(at("2026-11-01T04:00:00Z"));
        expect(result.days[1]?.start).toBe(at("2026-11-02T05:00:00Z"));
        expect(result.days[6]?.start).toBe(at("2026-11-07T05:00:00Z"));
        expect(result.days[0]?.entries).toBe(3);
        expect(result.days[1]?.entries).toBe(1);
        expect(result.spent).toBe(26);
    });
});

describe("logWeek figures", () => {
    const utc = zoneOf("UTC");
    const now = at("2026-12-23T15:00:00Z");

    it("counts income as an entry and never adds it to spending", () => {
        const result = logWeek(now, utc, 1, [
            row(at("2026-12-21T08:00:00Z"), 900, "salary"),
            row(at("2026-12-21T09:00:00Z"), -30, "food"),
            row(at("2026-12-21T10:00:00Z"), -12.5, "transport"),
        ]);

        expect(result.days[1]).toStrictEqual({
            entries: 3,
            firstExpenseCategoryId: "food",
            start: at("2026-12-21T00:00:00Z"),
        });
        expect(result.spent).toBe(42.5);
        expect([...result.categoryTotals]).toStrictEqual([
            ["food", 30],
            ["transport", 12.5],
        ]);
    });

    it("sums decimal amounts exactly", () => {
        const result = logWeek(now, utc, 1, [
            row(at("2026-12-22T08:00:00Z"), -0.1, "coffee"),
            row(at("2026-12-22T09:00:00Z"), -0.2, "coffee"),
            row(at("2026-12-22T10:00:00Z"), -19.99, "rent"),
            row(at("2026-12-22T11:00:00Z"), -0.01, "rent"),
        ]);

        expect(result.spent).toBe(20.3);
        expect(result.categoryTotals.get("coffee")).toBe(0.3);
        expect(result.categoryTotals.get("rent")).toBe(20);
    });

    it("picks the earliest expense for the day and ignores income before it", () => {
        const result = logWeek(now, utc, 1, [
            row(at("2026-12-24T12:00:00Z"), -4, "late"),
            row(at("2026-12-24T06:00:00Z"), 100, "salary"),
            row(at("2026-12-24T08:00:00Z"), -2, "first"),
        ]);

        expect(result.days[4]?.firstExpenseCategoryId).toBe("first");
        expect(result.days[4]?.entries).toBe(3);
    });

    it("keeps uncategorised spending in the total but not in category totals", () => {
        const result = logWeek(now, utc, 1, [
            row(at("2026-12-25T08:00:00Z"), -9, null),
            row(at("2026-12-25T09:00:00Z"), -6, "food"),
        ]);

        expect(result.days[5]?.firstExpenseCategoryId).toBeNull();
        expect(result.spent).toBe(15);
        expect([...result.categoryTotals]).toStrictEqual([["food", 6]]);
    });
});
