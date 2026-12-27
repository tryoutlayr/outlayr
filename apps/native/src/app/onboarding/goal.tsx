import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OnboardingGoal } from "@/screens/onboarding/goal";
import { OriGoal } from "@/screens/onboarding/ori/goal";

export default function GoalStep() {
    return useOriOnboarding() ? <OriGoal /> : <OnboardingGoal />;
}
