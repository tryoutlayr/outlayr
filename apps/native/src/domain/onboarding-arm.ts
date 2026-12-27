import * as Schema from "effect/Schema";

/**
 * Which first run a fresh install got. `short` and `current` are the arms of the `onboarding-short-flow` experiment;
 * `ori` is the redesign behind its own flag, and an install on it never enters the experiment.
 */
export const OnboardingArm = Schema.Literals(["short", "current", "ori"]);

export type OnboardingArm = typeof OnboardingArm.Type;
