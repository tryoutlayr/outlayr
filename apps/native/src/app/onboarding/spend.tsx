import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OriSpend } from "@/screens/onboarding/ori/spend";
import { OnboardingSpend } from "@/screens/onboarding/spend";

export default function SpendStep() {
    return useOriOnboarding() ? <OriSpend /> : <OnboardingSpend />;
}
