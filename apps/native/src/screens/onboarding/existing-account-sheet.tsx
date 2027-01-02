import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { ProviderSignInButtons } from "@/components/account/provider-sign-in-buttons";
import { NativeSheetContent } from "@/components/native-sheet-content";
import { Text } from "@/components/text";
import { useSheetInsets } from "@/components/use-sheet-insets";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { useProviderSignIn } from "@/lib/use-provider-sign-in";
import { useColors } from "@/theme/use-colors";

import { holdExistingForSignIn } from "./scan-sign-in";
import type { AuthClient } from "./scan-sign-in";
import { useSheetLeave } from "./sheet-leave";

export function ExistingAccountSheet({
    client,
    onOpenChange,
    open,
}: {
    client: AuthClient;
    onOpenChange: (open: boolean) => void;
    open: boolean;
}) {
    const t = useTranslation();
    const colors = useColors();
    const sheetInsets = useSheetInsets();
    const restoring = useAiGate() === "restoring";
    const leave = useSheetLeave();
    const { busy, error, start } = useProviderSignIn(client, { onActivate: leave.onActivate });
    const begin: typeof start = (request) => {
        holdExistingForSignIn(true);
        start(request);
    };

    return (
        <BottomSheet
            native
            nativeBackground={colors.background}
            onOpenChange={onOpenChange}
            open={open && !leave.leaving}
        >
            <SafeAreaInsetsContext.Provider value={sheetInsets}>
                <NativeSheetContent>
                    <Presented present={leave.present} />
                    <View className="gap-1">
                        <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                            {t("onboarding.existing.title")}
                        </Text>
                        <Text className="text-muted text-subtitle leading-snug">{t("onboarding.existing.body")}</Text>
                    </View>
                    <View className="gap-3 pt-5">
                        <ProviderSignInButtons
                            busy={busy}
                            disabled={restoring}
                            emailRoute="/onboarding/email"
                            onEmail={() => {
                                holdExistingForSignIn(true);
                                onOpenChange(false);
                            }}
                            start={begin}
                        />
                        {error === null ? null : (
                            <Text
                                accessibilityLiveRegion="polite"
                                className="text-danger text-subtitle leading-snug"
                                role="alert"
                            >
                                {error}
                            </Text>
                        )}
                    </View>
                </NativeSheetContent>
            </SafeAreaInsetsContext.Provider>
        </BottomSheet>
    );
}

function Presented({ present }: Pick<ReturnType<typeof useSheetLeave>, "present">) {
    useOnMount(present);
    return null;
}
