import { describe, expect, it } from "vite-plus/test";

import { nextAfterSpend } from "./onboarding-steps";

describe("nextAfterSpend", () => {
    it("sends the current arm to the consent step with the amount typed", () => {
        expect(nextAfterSpend({ arm: "current", amount: 1800 })).toStrictEqual({
            params: { amount: "1800" },
            pathname: "/onboarding/analytics",
        });
    });

    it("carries on without an amount when none was typed", () => {
        expect(nextAfterSpend({ arm: "current", amount: 0 })).toStrictEqual({
            params: {},
            pathname: "/onboarding/analytics",
        });
    });

    it("takes the short arm straight to the plan with or without a monthly amount", () => {
        expect(nextAfterSpend({ arm: "short", amount: 1800 })).toStrictEqual({
            params: { amount: "1800" },
            pathname: "/onboarding/plan",
        });
        expect(nextAfterSpend({ arm: "short", amount: null })).toStrictEqual({
            params: {},
            pathname: "/onboarding/plan",
        });
    });
});
