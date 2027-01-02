import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { newYearBannerDue, newYearOpen, newYearPaywall } from "./new-year-promo";
import { PaywallTrigger } from "./paywall-trigger";

const caracas = (stamp: string) => Date.parse(`${stamp}-04:00`);
const OPEN = caracas("2027-01-01T12:00:00");
const ZONE = namedZone("America/Caracas");
if (ZONE === null) {
    throw new Error("America/Caracas zone unavailable");
}

describe("newYearOpen", () => {
    it("runs from December 29 through January 10 on Caracas days", () => {
        expect(newYearOpen(caracas("2026-12-28T23:59:59.999"))).toBeFalsy();
        expect(newYearOpen(caracas("2026-12-29T00:00:00"))).toBeTruthy();
        expect(newYearOpen(caracas("2027-01-10T23:59:59.999"))).toBeTruthy();
        expect(newYearOpen(caracas("2027-01-11T00:00:00"))).toBeFalsy();
    });
});

describe("newYearPaywall", () => {
    it("never reaches the onboarding paywall, whose experiment is running", () => {
        for (const day of ["2026-12-29", "2027-01-01", "2027-01-10"]) {
            expect(newYearPaywall("onboarding", caracas(`${day}T12:00:00`))).toBeFalsy();
        }
    });

    it("dresses only the listed entry points, and only during the window", () => {
        const seasonal = PaywallTrigger.literals.filter((trigger) => newYearPaywall(trigger, OPEN));
        expect(seasonal).toStrictEqual([
            "accounts",
            "banks",
            "free_plan",
            "monthly_recap",
            "new_year_2027",
            "regular_accounts",
            "settings",
            "usage",
        ]);
        expect(newYearPaywall("new_year_2027", caracas("2027-01-11T00:00:00"))).toBeFalsy();
    });
});

describe("newYearBannerDue", () => {
    const due = { closedAt: 0, firstEntryAt: caracas("2026-11-01T12:00:00"), nowMs: OPEN, zone: ZONE };

    it("comes back the local day after it was closed", () => {
        expect(newYearBannerDue(due)).toBeTruthy();
        expect(newYearBannerDue({ ...due, closedAt: caracas("2027-01-01T00:00:00") })).toBeFalsy();
        expect(newYearBannerDue({ ...due, closedAt: caracas("2026-12-31T23:59:00") })).toBeTruthy();
    });

    it("waits for a ledger older than the first-week card", () => {
        expect(newYearBannerDue({ ...due, firstEntryAt: null })).toBeFalsy();
        expect(newYearBannerDue({ ...due, firstEntryAt: caracas("2026-12-20T12:00:00") })).toBeFalsy();
        expect(newYearBannerDue({ ...due, firstEntryAt: caracas("2026-12-17T12:00:00") })).toBeTruthy();
    });

    it("stays away outside the window", () => {
        expect(newYearBannerDue({ ...due, nowMs: caracas("2027-01-11T00:00:00") })).toBeFalsy();
    });
});
