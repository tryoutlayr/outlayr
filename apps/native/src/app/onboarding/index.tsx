import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";

import { useChosenOnboardingArm } from "@/hooks/use-onboarding-arm";
import { useAppImportSession } from "@/lib/app-import-session";
import { useWhen } from "@/lib/lifecycle";
import { holdExistingForSignIn } from "@/screens/onboarding/scan-sign-in";
import { OnboardingWelcome } from "@/screens/onboarding/welcome";

export default function OnboardingIndex() {
    const { arm: forced } = useLocalSearchParams<{ arm?: string }>();
    const arm = useChosenOnboardingArm(forced);
    const router = useRouter();
    const { pending } = useAppImportSession();

    // A backup opened in Outlayr before the first run lands here, since the guard keeps the ledger's routes shut.
    useWhen(pending !== null, () => {
        holdExistingForSignIn(false);
        router.push("/onboarding/import/money-manager/open");
    });

    return arm === null ? <View className="bg-fr-ground flex-1" /> : <OnboardingWelcome short={arm === "short"} />;
}
