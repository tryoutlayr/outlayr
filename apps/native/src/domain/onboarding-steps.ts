import type { Href } from "expo-router";

import type { OnboardingArm } from "./onboarding-arm";

export interface AfterSpendInput {
    arm: OnboardingArm;
    amount: number | null;
}

export function nextAfterSpend({ amount, arm }: AfterSpendInput): Href {
    const params = amount === null || amount <= 0 ? {} : { amount: String(amount) };
    return { params, pathname: arm === "short" ? "/onboarding/plan" : "/onboarding/analytics" };
}
