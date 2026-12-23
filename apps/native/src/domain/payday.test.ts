import { nextDateInZone } from "@outlayr/money/recurrence";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { LAST_DAY, payDates, paydaysFrom, paySchedules } from "./payday";
import type { PayPattern } from "./payday";

const ZONE = namedZone("America/New_York") ?? expect.unreachable("Missing zone");
const calendar = zonedCalendar(ZONE);
const on = (iso: string) => new Date(`${iso}T17:00:00Z`);
const keys = (dates: readonly Date[]) => dates.map((date) => calendar.dayKey(date.getTime()));

describe("payDates", () => {
    it.each<[string, PayPattern, string, string[]]>([
        [
            "last day follows each month's length",
            { day: LAST_DAY, kind: "monthly" },
            "2027-01-31",
            ["2027-01-31", "2027-02-28", "2027-03-31"],
        ],
        [
            "twice a month crosses the year",
            { days: [15, LAST_DAY], kind: "twice" },
            "2026-12-23",
            ["2026-12-31", "2027-01-15", "2027-01-31"],
        ],
        [
            "two days that both clamp in February are one payday there",
            { days: [30, LAST_DAY], kind: "twice" },
            "2027-02-01",
            ["2027-02-28", "2027-03-30", "2027-03-31"],
        ],
        ["today counts", { kind: "weekly", weekday: 3 }, "2026-12-23", ["2026-12-23", "2026-12-30", "2027-01-06"]],
        [
            "weeks keep their day across a clock change",
            { kind: "weekly", weekday: 5 },
            "2027-03-06",
            ["2027-03-12", "2027-03-19", "2027-03-26"],
        ],
    ])("%s", (_, pattern, from, expected) => {
        expect(keys(payDates(pattern, on(from), 3, ZONE))).toStrictEqual(expected);
    });
});

describe("paySchedules", () => {
    it.each<[string, PayPattern, string]>([
        ["last day first paid in February", { day: LAST_DAY, kind: "monthly" }, "2027-02-28"],
        ["twice a month", { days: [15, LAST_DAY], kind: "twice" }, "2027-02-15"],
        ["twice a month, starting with the later day", { days: [1, 16], kind: "twice" }, "2026-12-16"],
        ["every two weeks on the second week", { kind: "fortnightly", weekday: 5 }, "2027-01-08"],
    ])("repeats on the dates the form showed: %s", (_, pattern, next) => {
        const shown = keys(paydaysFrom(pattern, on(next), 6, ZONE));
        const saved = paySchedules(pattern, on(next), ZONE).flatMap(({ anchorDay, coefficient, date, type }) => {
            const chain = [date];
            while (chain.length < 6) {
                const from = chain.at(-1) ?? date;
                chain.push(
                    nextDateInZone(ZONE, from, type, coefficient, anchorDay) ?? expect.unreachable("Chain ended")
                );
            }
            return chain;
        });
        const inOrder = saved.toSorted((a, b) => a.getTime() - b.getTime());
        expect(keys(inOrder).slice(0, 6)).toStrictEqual(shown);
    });
});
