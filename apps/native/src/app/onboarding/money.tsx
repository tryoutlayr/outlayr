import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OnboardingMoney } from "@/screens/onboarding/money";
import { OriMoney } from "@/screens/onboarding/ori/money";

export default function MoneyStep() {
    return useOriOnboarding() ? <OriMoney /> : <OnboardingMoney />;
}
