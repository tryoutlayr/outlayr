import { useRouter } from "expo-router";
import { View } from "react-native";

import { SmileProgress } from "@/components/first-run-parts";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { VoiceEntryScreen } from "@/screens/transaction/voice";

import { firstEntryHref } from "./first-entry-seed";
import { SHORT_STEP_PROGRESS } from "./progress";
import { EntryAdoptionGate } from "./scan";

export function OnboardingVoice() {
    const router = useRouter();
    const currency = useGlobalCurrency(useDatabase());
    return (
        <EntryAdoptionGate door="voice">
            <View className="bg-background android:pt-safe flex-1">
                <View className="items-center pt-4">
                    <SmileProgress value={SHORT_STEP_PROGRESS.voice} />
                </View>
                <VoiceEntryScreen onEntry={(draft) => router.dismissTo(firstEntryHref(draft, currency))} />
            </View>
        </EntryAdoptionGate>
    );
}
