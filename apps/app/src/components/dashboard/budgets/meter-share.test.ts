import { describe, expect, it } from "vite-plus/test";

import { todayShareOf } from "./meter-share";

describe("where the Today marker sits on a budget's bar", () => {
    it.each([
        [
            "reaches the end on the last day instead of stopping a day short",
            "2026-12-01",
            "2026-12-31",
            "2026-12-31",
            1,
        ],
        ["counts the first day instead of sitting at zero", "2026-12-01", "2026-12-31", "2026-12-01", 1 / 31],
        ["measures February by its own length", "2027-02-01", "2027-02-28", "2027-02-14", 14 / 28],
        ["measures a week by its days, across a month's end", "2026-11-30", "2026-12-06", "2026-12-02", 3 / 7],
        ["follows a month that starts on the 15th", "2026-12-15", "2027-01-14", "2027-01-01", 18 / 31],
        ["fills a budget that lasts one day", "2026-12-24", "2026-12-24", "2026-12-24", 1],
    ])("%s", (_, from, to, today, share) => {
        expect(todayShareOf({ from, to }, today)).toBeCloseTo(share, 10);
    });

    it("leaves a closed or future window unmarked", () => {
        expect(todayShareOf({ from: "2026-11-01", to: "2026-11-30" }, "2026-12-01")).toBeNull();
        expect(todayShareOf({ from: "2027-01-01", to: "2027-01-31" }, "2026-12-31")).toBeNull();
    });

    it("leaves a past month unmarked when its limit still runs", () => {
        const year = { from: "2026-01-01", to: "2026-12-31" };
        expect(todayShareOf(year, "2026-12-15", { from: "2026-10-01", to: "2026-10-31" })).toBeNull();
        expect(todayShareOf(year, "2026-12-15", { from: "2026-12-01", to: "2026-12-31" })).toBeCloseTo(349 / 365, 10);
    });
});
