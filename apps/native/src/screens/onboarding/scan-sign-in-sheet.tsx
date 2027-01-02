import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { Pressable, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { ProviderSignInButtons } from "@/components/account/provider-sign-in-buttons";
import { NativeSheetContent } from "@/components/native-sheet-content";
import { Text } from "@/components/text";
import { useSheetInsets } from "@/components/use-sheet-insets";
import { useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { holdEntryForSignIn, useEntrySignIn } from "./scan-sign-in";
import type { AuthClient, EntryDoor } from "./scan-sign-in";
import { useSheetLeave } from "./sheet-leave";

export function EntrySignInSheet({
    client,
    door,
    onOpenChange,
    onType,
    open,
}: {
    client: AuthClient | null;
    door: EntryDoor;
    onOpenChange: (open: boolean) => void;
    onType: () => void;
    open: boolean;
}) {
    const t = useTranslation();
    const colors = useColors();
    const sheetInsets = useSheetInsets();
    const leave = useSheetLeave();
    return (
        <BottomSheet
            native
            nativeBackground={colors.background}
            onOpenChange={onOpenChange}
            open={open && !leave.leaving}
        >
            <SafeAreaInsetsContext.Provider value={sheetInsets}>
                <NativeSheetContent>
                    <View className="gap-1">
                        <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                            {t(door === "voice" ? "onboarding.voice.signInTitle" : "onboarding.scan.signInTitle")}
                        </Text>
                        <Text className="text-muted text-subtitle leading-snug">
                            {t(door === "voice" ? "onboarding.voice.signInBody" : "onboarding.scan.signInBody")}
                        </Text>
                    </View>
                    <View className="gap-3 pt-5">
                        {client ? <EntryProviders client={client} door={door} leave={leave} /> : null}
                        <Pressable accessibilityRole="button" className="active:opacity-60" onPress={onType}>
                            <Text className="font-sans-medium text-muted text-subtitle pt-1 text-center">
                                {t(door === "voice" ? "onboarding.voice.type" : "onboarding.firstEntry.type")}
                            </Text>
                        </Pressable>
                    </View>
                </NativeSheetContent>
            </SafeAreaInsetsContext.Provider>
        </BottomSheet>
    );
}

function EntryProviders({
    client,
    door,
    leave,
}: {
    client: AuthClient;
    door: EntryDoor;
    leave: ReturnType<typeof useSheetLeave>;
}) {
    const { restoring, signIn } = useEntrySignIn(client, leave.onActivate);
    useOnMount(leave.present);
    const start: typeof signIn.start = (request) => {
        holdEntryForSignIn(door);
        signIn.start(request);
    };

    return (
        <>
            <ProviderSignInButtons busy={signIn.busy} disabled={restoring} start={start} />
            {signIn.error === null ? null : (
                <Text accessibilityLiveRegion="polite" className="text-danger text-subtitle leading-snug" role="alert">
                    {signIn.error}
                </Text>
            )}
        </>
    );
}
