import { describe, expect, it } from "vite-plus/test";

import { nextAfterSpend } from "./onboarding-steps";

describe("nextAfterSpend", () => {
    it("sends the current arm to the consent step with the amount typed and its currency", () => {
        expect(nextAfterSpend({ arm: "current", amount: 1800, currency: "USD" })).toStrictEqual({
            params: { amount: "1800", currency: "USD" },
            pathname: "/onboarding/analytics",
        });
    });

    it("carries on without an amount when none was typed", () => {
        expect(nextAfterSpend({ arm: "current", amount: 0, currency: "USD" })).toStrictEqual({
            params: {},
            pathname: "/onboarding/analytics",
        });
    });

    it("takes the short arm straight to the plan with or without a monthly amount", () => {
        expect(nextAfterSpend({ arm: "short", amount: 1800, currency: "USD" })).toStrictEqual({
            params: { amount: "1800", currency: "USD" },
            pathname: "/onboarding/plan",
        });
        expect(nextAfterSpend({ arm: "short", amount: null, currency: "USD" })).toStrictEqual({
            params: {},
            pathname: "/onboarding/plan",
        });
    });
});
