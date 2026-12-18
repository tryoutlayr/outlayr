import { describe, expect, it } from "vite-plus/test";

import { chartAxis, finishStripModel, netAdditions, scenarioTiming } from "./detail-model";
import type { MonthAdded } from "./model";

const month = (value: string, net: number, current = false, opening = false): MonthAdded => ({
    added: Math.max(0, net),
    current,
    month: value,
    net,
    opening,
});

describe("finishStripModel", () => {
    it("places the due and projected markers by days from today and labels each month", () => {
        const strip = finishStripModel("2026-12-18", "2027-06-18", "2027-09-18");
        expect(strip.duePercent).toBeCloseTo(66.42, 1);
        expect(strip.projectedPercent).toBe(100);
        expect(strip.months).toStrictEqual([
            "2026-12",
            "2027-01",
            "2027-02",
            "2027-03",
            "2027-04",
            "2027-05",
            "2027-06",
            "2027-07",
            "2027-08",
            "2027-09",
        ]);
    });

    it("extends the track to the due date when the projection finishes early", () => {
        const strip = finishStripModel("2026-12-18", "2027-06-18", "2027-03-18");
        expect(strip.projectedPercent).toBeLessThan(strip.duePercent);
        expect(strip.duePercent).toBe(100);
    });
});

describe("scenarioTiming", () => {
    it("names whole months late, on time and early against the target date", () => {
        expect(scenarioTiming("2027-06-18", "2027-09-18")).toStrictEqual({ kind: "late", months: 3 });
        expect(scenarioTiming("2027-06-18", "2027-06-18")).toStrictEqual({ kind: "onTime" });
        expect(scenarioTiming("2027-06-18", "2027-03-18")).toStrictEqual({ kind: "early", months: 3 });
        expect(scenarioTiming("2027-06-18", null)).toStrictEqual({ kind: "none" });
    });
});

describe("chartAxis", () => {
    it("rounds a domain into even ticks from zero", () => {
        expect(chartAxis(2953.58)).toStrictEqual({ floor: 0, ticks: [0, 1000, 2000, 3000], top: 3000 });
        expect(chartAxis(1200)).toStrictEqual({ floor: 0, ticks: [0, 500, 1000, 1500], top: 1500 });
    });
});

describe("netAdditions", () => {
    it("sums completed months apart from the open month and the opening partial month", () => {
        const result = netAdditions([
            month("2026-06", 50, false, true),
            month("2026-07", 180),
            month("2026-08", 180),
            month("2026-12", 100, true),
        ]);
        expect(result.full).toStrictEqual({ count: 2, from: "2026-07", to: "2026-08", total: 360 });
        expect(result.current).toStrictEqual({ month: "2026-12", total: 100 });
    });
});
