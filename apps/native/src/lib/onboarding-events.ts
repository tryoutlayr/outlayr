import type { MoneyGoal } from "@/domain/money-goal";
import { posthog } from "@/lib/posthog";

interface OnboardingEvents {
    onboarding_budget: { outcome: "kept" | "skipped" };
    onboarding_completed: { via: "flow" | "existingAccount" };
    onboarding_goal_chosen: { goal: typeof MoneyGoal.Type };
}

export function trackOnboarding<Event extends keyof OnboardingEvents>(
    event: Event,
    properties: OnboardingEvents[Event]
): void {
    posthog?.capture(event, properties);
}
