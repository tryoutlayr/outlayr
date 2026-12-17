import * as Schema from "effect/Schema";

/** Which first run a fresh install got from the `onboarding-short-flow` experiment. */
export const OnboardingArm = Schema.Literals(["short", "current"]);

export type OnboardingArm = typeof OnboardingArm.Type;
