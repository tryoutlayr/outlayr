import { describe, expect, it } from "vite-plus/test";

import { boughtAsPro, fixPaymentUrlOf, proStatusOf } from "./pro-status";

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

describe("boughtAsPro", () => {
    it("never tells someone who picked Pro + Banking after the rename that it used to be Pro", () => {
        const banking = { period: "monthly", tier: "pro_banking" } as const;
        expect(boughtAsPro(banking, new Date("2026-11-29T23:59:59Z"))).toBeTruthy();
        expect(boughtAsPro(banking, new Date("2026-11-30T00:00:00Z"))).toBeFalsy();
        expect(boughtAsPro({ period: "monthly", tier: "pro" }, new Date("2026-11-17T15:51:36Z"))).toBeFalsy();
    });
});
