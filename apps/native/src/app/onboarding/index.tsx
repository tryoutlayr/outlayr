import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";

import { forcedArm, useChosenOnboardingArm } from "@/hooks/use-onboarding-arm";
import { useOnboardingResume } from "@/hooks/use-onboarding-resume";
import { useAppImportSession } from "@/lib/app-import-session";
import { useWhen } from "@/lib/lifecycle";
import { holdExistingForSignIn } from "@/screens/onboarding/scan-sign-in";
import { OnboardingWelcome } from "@/screens/onboarding/welcome";

export default function OnboardingIndex() {
    const { arm: forced } = useLocalSearchParams<{ arm?: string }>();
    const arm = useChosenOnboardingArm(forced);
    // A link that names an arm asks for that arm's first screen.
    const settled = useOnboardingResume({ fresh: forcedArm(forced) !== null, ready: arm !== null });
    const router = useRouter();
    const { pending } = useAppImportSession();

    // A backup opened in Outlayr before the first run lands here, since the guard keeps the ledger's routes shut.
    useWhen(pending !== null, () => {
        holdExistingForSignIn(false);
        router.push("/onboarding/import/money-manager/open");
    });

    return arm === null || !settled ? <View className="bg-fr-ground flex-1" /> : <OnboardingWelcome arm={arm} />;
}
