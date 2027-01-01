import { Stack } from "expo-router";
import { View } from "react-native";

import { useTranslation } from "@/i18n/context";
import { isPad } from "@/lib/is-pad";
import { screenFrameLayout } from "@/navigation/screen-frame";
import { TabPauseProvider } from "@/navigation/tab-pause-provider";
import { useWideSplit } from "@/navigation/wide-split";

export const unstable_settings = { anchor: "runway" };

// An empty view, not an empty string: the native title stays "Runway" for the menu a long press on Back opens.
function BlankTitle() {
    return <View />;
}

export default function RunwayTabLayout() {
    const t = useTranslation();
    // A split's bar follows the detail pane, so a large title would never collapse as the list scrolls under it.
    const wideSplit = useWideSplit();
    const split = isPad && wideSplit;
    return (
        <TabPauseProvider>
            <Stack screenLayout={screenFrameLayout} screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
                <Stack.Screen
                    name="runway"
                    options={{ headerTitle: BlankTitle, headerTransparent: true, title: t("nav.tab.runway") }}
                />
                <Stack.Screen name="tools">
                    <Stack.Header transparent />
                    <Stack.Screen.Title large={!split}>{t("nav.tools")}</Stack.Screen.Title>
                </Stack.Screen>
                <Stack.Screen name="goals" options={{ title: t("explore.goals") }} />
                <Stack.Screen name="goals/[id]">
                    <Stack.Header transparent />
                </Stack.Screen>
                <Stack.Screen name="debts" options={{ title: t("debts.title") }} />
                <Stack.Screen name="installments" options={{ title: t("accounts.installments.title") }} />
                {/* On a wide screen each column brings a header. Hidden here, so it never shows on the way in. */}
                <Stack.Screen name="settings">
                    <Stack.Header hidden={wideSplit} transparent />
                    <Stack.Screen.Title>{t("settings.screenTitle")}</Stack.Screen.Title>
                </Stack.Screen>
            </Stack>
        </TabPauseProvider>
    );
}
