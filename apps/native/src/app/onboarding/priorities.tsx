import { Redirect } from "expo-router";

import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OriPriorities } from "@/screens/onboarding/ori/priorities";

export default function PrioritiesStep() {
    return useOriOnboarding() ? <OriPriorities /> : <Redirect href="/onboarding" />;
}
