import { Stack } from "expo-router";

import { useTranslation } from "@/i18n/context";
import { useAppBarOptions } from "@/navigation/material-chrome";
import { TabPauseProvider } from "@/navigation/tab-pause-provider";
import { useWideSplit } from "@/navigation/wide-split";

export const unstable_settings = { anchor: "runway" };

export default function RunwayTabLayout() {
    const t = useTranslation();
    const appBar = useAppBarOptions();
    const wideSplit = useWideSplit();
    return (
        <TabPauseProvider>
            <Stack screenOptions={appBar}>
                <Stack.Screen name="runway" options={{ title: t("nav.tab.runway") }} />
                <Stack.Screen name="tools" options={{ title: t("nav.tools") }} />
                <Stack.Screen name="goals" options={{ title: t("explore.goals") }} />
                <Stack.Screen name="debts" options={{ title: t("debts.title") }} />
                <Stack.Screen name="installments" options={{ title: t("accounts.installments.title") }} />
                {/* On a wide screen each column brings a header. */}
                <Stack.Screen name="settings" options={{ headerShown: !wideSplit, title: t("settings.screenTitle") }} />
            </Stack>
        </TabPauseProvider>
    );
}
