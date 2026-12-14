import { describe, expect, it } from "vite-plus/test";

import { fixPaymentUrlOf, proStatusOf } from "./pro-status";

const TRIAL_ENDS = new Date(2026, 10, 7, 21, 30);

describe("proStatusOf", () => {
    it("words a cancelled trial as ending, so no charge is promised", () => {
        const term = { expirationDateMillis: TRIAL_ENDS.getTime(), periodType: "TRIAL" };
        expect(proStatusOf({ ...term, willRenew: true })).toStrictEqual({ kind: "trial", on: TRIAL_ENDS });
        expect(proStatusOf({ ...term, willRenew: false })).toStrictEqual({ kind: "ends", on: TRIAL_ENDS });
        expect(proStatusOf({ expirationDateMillis: null, periodType: "NORMAL", willRenew: false })).toStrictEqual({
            kind: "lifetime",
        });
    });
});

describe("fixPaymentUrlOf", () => {
    it("asks only a failing renewal to fix its card, on the store it was bought from", () => {
        const failing = { billingIssueDetectedAtMillis: TRIAL_ENDS.getTime(), store: "PLAY_STORE" };
        expect(fixPaymentUrlOf({ ...failing, billingIssueDetectedAtMillis: null }, "https://manage")).toBeNull();
        expect(fixPaymentUrlOf(failing, "https://manage")).toBe("https://manage");
        expect(fixPaymentUrlOf(failing, null)).toBe("https://play.google.com/store/account/subscriptions");
        expect(fixPaymentUrlOf({ ...failing, store: "PROMOTIONAL" }, null)).toBeNull();
    });
});
