import { Redirect } from "expo-router";

import { useOriOnboarding } from "@/hooks/use-onboarding-arm";
import { OriReminder } from "@/screens/onboarding/ori/reminder";

export default function ReminderStep() {
    return useOriOnboarding() ? <OriReminder /> : <Redirect href="/onboarding" />;
}
