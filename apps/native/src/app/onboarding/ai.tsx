import { Redirect } from "expo-router";

import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OriAi } from "@/screens/onboarding/ori/ai";

export default function AiStep() {
    return useOriOnboarding() ? <OriAi /> : <Redirect href="/onboarding" />;
}
