import { useRouter } from "expo-router";
import type { AccessibilityActionEvent } from "react-native";

import { useVoiceAvailability } from "@/hooks/use-ori-availability";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";

export const DICTATE = "/transactions/dictate";

export function useLogAddButton() {
    const t = useTranslation();
    const router = useRouter();
    const haptics = useHaptics();
    const canDictate = useVoiceAvailability();
    const keypad = () => router.push("/transactions/keypad");
    const dictate = () => {
        haptics("selection");
        router.push(DICTATE);
    };
    return {
        accessibilityActions: canDictate ? [{ label: t("log.add.dictate"), name: "dictate" }] : undefined,
        accessibilityHint: canDictate ? t("log.add.holdHint") : undefined,
        accessibilityLabel: t("log.add.transaction"),
        onAccessibilityAction: (event: AccessibilityActionEvent) => {
            if (canDictate && event.nativeEvent.actionName === "dictate") {
                dictate();
            }
        },
        onLongPress: canDictate ? dictate : keypad,
        onPress: keypad,
    };
}
