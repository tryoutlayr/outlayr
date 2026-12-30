import type { Href } from "expo-router";

import type { OnboardingArm } from "./onboarding-arm";

/** The redesign's steps in the order they are walked, which is what its progress bar measures. */
const ORI_STEPS = [
    "goal",
    "priorities",
    "subscriptions",
    "money",
    "ai",
    "first-entry",
    "spend",
    "reminder",
    "analytics",
    "plan",
] as const;

export type OriStepName = (typeof ORI_STEPS)[number];

export const oriProgress = (step: OriStepName) => (ORI_STEPS.indexOf(step) + 1) / ORI_STEPS.length;

export const nextAfterGoal = (arm: OnboardingArm): Href =>
    arm === "ori" ? "/onboarding/priorities" : "/onboarding/money";

export const nextAfterMoney = (arm: OnboardingArm): Href =>
    arm === "ori" ? "/onboarding/ai" : "/onboarding/first-entry";

type ReceiptArm = Exclude<OnboardingArm, "ori">;

export interface AfterSpendInput {
    arm: ReceiptArm;
    amount: number | null;
    /** What the amount was typed in. It rides along because a reopened plan has no other way to tell. */
    currency: string;
}

const AFTER_SPEND = {
    current: "/onboarding/analytics",
    short: "/onboarding/plan",
} as const satisfies Record<ReceiptArm, Href>;

export function nextAfterSpend({ amount, arm, currency }: AfterSpendInput): Href {
    const params = amount === null || amount <= 0 ? {} : { amount: String(amount), currency };
    return { params, pathname: AFTER_SPEND[arm] };
}
