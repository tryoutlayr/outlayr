import { describe, expect, it } from "vite-plus/test";

import { resumablePath } from "./onboarding-path";

const WELCOME = { name: "onboarding/index" };

describe("resumablePath", () => {
    it("keeps the steps above the welcome screen with the params they were opened with", () => {
        expect(
            resumablePath([
                WELCOME,
                { name: "onboarding/goal" },
                { name: "onboarding/money", params: {} },
                { name: "onboarding/spend" },
                { name: "onboarding/plan", params: { amount: "1800" } },
            ])
        ).toStrictEqual([
            { name: "onboarding/goal", params: {} },
            { name: "onboarding/money", params: {} },
            { name: "onboarding/spend", params: {} },
            { name: "onboarding/plan", params: { amount: "1800" } },
        ]);
    });

    it("stops below the offer, so a relaunch never opens on a paywall", () => {
        expect(
            resumablePath([
                WELCOME,
                { name: "onboarding/plan", params: { amount: "1800" } },
                { name: "onboarding/pro" },
            ])
        ).toStrictEqual([{ name: "onboarding/plan", params: { amount: "1800" } }]);
    });

    it("drops everything above a screen that can't reopen, even a step that could", () => {
        expect(
            resumablePath([WELCOME, { name: "onboarding/import/index" }, { name: "onboarding/goal" }])
        ).toStrictEqual([]);
    });
});
