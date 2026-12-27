import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OriPlan } from "@/screens/onboarding/ori/plan";
import { OnboardingPlan } from "@/screens/onboarding/plan";

export default function PlanStep() {
    return useOriOnboarding() ? <OriPlan /> : <OnboardingPlan />;
}
