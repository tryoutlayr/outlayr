import { Redirect } from "expo-router";

import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OriSubscriptions } from "@/screens/onboarding/ori/subscriptions";

export default function SubscriptionsStep() {
    return useOriOnboarding() ? <OriSubscriptions /> : <Redirect href="/onboarding" />;
}
