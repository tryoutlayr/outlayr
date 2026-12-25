import { describe, expect, it } from "vite-plus/test";

import { balanceDifference, checkedAge } from "./balance-check";
import { probeIn } from "./dst-probe";

const at = (month: number, day: number, hour = 12, minute = 0) => new Date(2026, month, day, hour, minute);

const ageInNewYork = (...args: number[]) =>
    JSON.parse(probeIn("America/New_York", ["checked-age", ...args.map(String)]));

describe("how long ago an account was checked", () => {
    it("turns to yesterday at midnight, not 24 hours after the check", () => {
        expect(checkedAge(at(9, 31, 23, 50), at(10, 1, 0, 10).getTime())).toStrictEqual({ state: "yesterday" });
    });

    it("counts whole days across the spring clock change", () => {
        expect(ageInNewYork(2027, 2, 13, 12, 0, 2027, 2, 15, 0, 30)).toStrictEqual({ days: 2, state: "daysAgo" });
    });
});

describe("the adjustment that makes the ledger match the bank", () => {
    it("is zero when the figures agree, float noise included", () => {
        expect(balanceDifference(0.1 + 0.2, 0.3, "USD")).toBe(0);
    });

    it("rounds to the currency's own precision", () => {
        expect(balanceDifference(1000.4, 1000, "JPY")).toBe(0);
        expect(balanceDifference(-500.004, -480, "USD")).toBe(20);
    });
});
