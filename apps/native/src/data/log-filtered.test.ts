import { RECURRING_TYPE, landingDate } from "@outlayr/money/recurrence";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { formatDueDay } from "@/domain/dates";
import { chargesInWeekAhead, groupByMonth } from "@/domain/upcoming";

import { upcomingSchedules } from "./log-filtered";
import type { TransactionWithCategory } from "./transactions";
import { mergeUpcoming } from "./upcoming-merge";

const at = (year: number, month: number, day: number, hour = 0): Date => new Date(year, month - 1, day, hour);

function carrier(overrides: Partial<TransactionWithCategory> & { date: Date }): TransactionWithCategory {
    return {
        amount: 9.99,
        amountUsd: 9.99,
        categoryColor: null,
        categoryEmoji: null,
        categoryIcon: null,
        categoryId: null,
        categoryName: null,
        createdBy: null,
        currency: "USD",
        customColor: null,
        day: new Date(overrides.date.getFullYear(), overrides.date.getMonth(), overrides.date.getDate()),
        emoji: null,
        exchangeRate: null,
        exchangeRateType: null,
        feeForId: null,
        icon: null,
        id: "carrier",
        imageColor: null,
        imageUri: null,
        income: false,
        installmentId: null,
        lent: 0,
        note: "Netflix",
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.monthly,
        transferId: null,
        uncleared: false,
        unreviewed: false,
        unsent: false,
        ...overrides,
    };
}

describe("landingDate", () => {
    it("advances from the day the chain was written for, not the short month it was clamped into", () => {
        // 31 Jan monthly, clamped to 28 Feb by the backfill, which recorded the
        // anchor it was clamped from. March has a 31st, so the charge goes back.
        const row = carrier({ date: at(2025, 2, 28, 9), recurringAnchorDay: 31 });

        expect(landingDate(row, at(2025, 3, 5))).toStrictEqual(at(2025, 3, 31));
    });

    it("projects from the instant's own day, not the day a peer in another zone stored", () => {
        // What a row written a zone ahead looks like here: `day` reads as the
        // 14th while the charge itself happened on the 15th.
        const row = carrier({ date: at(2025, 3, 15, 9), day: at(2025, 3, 14) });

        expect(landingDate(row, at(2025, 3, 20))).toStrictEqual(at(2025, 4, 15));
    });
});

describe("upcomingSchedules", () => {
    it("groups Madrid's 00:30 charge with today in Caracas and cuts off at the 14th home midnight", () => {
        const madrid = namedZone("Europe/Madrid");
        const home = namedZone("America/Caracas");
        if (!madrid || !home) {
            throw new Error("missing Madrid or Caracas zone");
        }
        const now = new Date("2026-02-28T16:00:00Z");
        const { at: madridAt } = zonedCalendar(madrid);
        const today = carrier({ date: madridAt(2026, 2, 1, 0, 30), id: "today" });
        const tomorrow = carrier({ date: new Date("2026-03-01T04:00:00Z"), id: "tomorrow" });
        const last = carrier({ date: madridAt(2026, 2, 14, 0, 30), id: "last" });
        const outside = carrier({ date: new Date("2026-03-14T04:00:00Z"), id: "outside" });
        const { rows } = upcomingSchedules([outside, last, tomorrow, today], now, true, home);
        const entries = mergeUpcoming(rows, [], now, { zone: home });
        const months = groupByMonth(entries, (entry) => entry.date, home);
        expect(months.map((month) => month.rows.map((entry) => entry.id))).toStrictEqual([
            ["today"],
            ["tomorrow", "last"],
        ]);
        expect(entries.slice(0, 2).map(({ date }) => formatDueDay(date, now, "en", home))).toStrictEqual([
            "Today",
            "Tomorrow",
        ]);
    });

    it("includes the entire home end day and excludes the next midnight", () => {
        const zone = namedZone("America/Caracas");
        if (!zone) {
            throw new Error("missing Caracas zone");
        }
        const now = new Date("2026-02-28T16:00:00Z");
        const recurringEndDate = new Date("2026-02-28T04:00:00Z");
        const rows = [
            carrier({ date: new Date("2026-03-01T03:59:00Z"), id: "last", recurringEndDate }),
            carrier({ date: new Date("2026-03-01T04:00:00Z"), id: "expired", recurringEndDate }),
            carrier({ date: new Date("2026-02-01T00:30:00Z"), id: "jan31", recurringEndDate }),
        ];
        const { schedules } = upcomingSchedules(rows, now, false, zone);
        expect(schedules.map((row) => row.id)).toStrictEqual(["jan31", "last"]);
        expect(chargesInWeekAhead(schedules, now, zone).map((row) => row.date)).toStrictEqual([
            recurringEndDate,
            new Date("2026-03-01T03:59:00Z"),
        ]);
    });

    it("drops a schedule whose next charge falls after its end date", () => {
        const ended = carrier({ date: at(2026, 10, 23, 9), recurringEndDate: at(2026, 10, 28) });
        const live = carrier({ date: at(2026, 10, 17, 9), id: "live" });

        expect(upcomingSchedules([ended, live], at(2026, 11, 2), false).rows.map((row) => row.id)).toStrictEqual([
            "live",
        ]);
    });

    it("keeps a charge that lands on the end date itself", () => {
        const row = carrier({ date: at(2026, 10, 23, 9), recurringEndDate: at(2026, 11, 23) });

        expect(upcomingSchedules([row], at(2026, 11, 2), false).rows).toHaveLength(1);
    });
});
