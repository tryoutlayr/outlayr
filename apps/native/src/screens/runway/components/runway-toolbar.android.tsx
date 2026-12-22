import Settings01Icon from "@hugeicons-pro/core-stroke-rounded/Settings01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Stack, useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { trackExploreItem } from "@/navigation/analytics";
import { useMaterialColors } from "@/theme/use-material-colors";

export function RunwayToolbar() {
    const router = useRouter();
    const t = useTranslation();
    const m3 = useMaterialColors();
    const openSettings = () => {
        trackExploreItem("settings", "gear");
        router.push("/settings");
    };
    return (
        <Stack.Toolbar placement="right">
            <Stack.Toolbar.View>
                <View style={{ alignItems: "center", flexDirection: "row" }}>
                    <Pressable
                        accessibilityLabel={t("nav.tools")}
                        accessibilityRole="button"
                        className="active:opacity-60"
                        hitSlop={6}
                        onPress={() => router.push("/tools")}
                        style={{ justifyContent: "center", paddingHorizontal: 6 }}
                        testID="runway-tools"
                    >
                        <Text className="font-sans-medium text-body" style={{ color: m3.primary }}>
                            {t("nav.tools")}
                        </Text>
                    </Pressable>
                    <Pressable
                        accessibilityLabel={t("runway.openSettings")}
                        accessibilityRole="button"
                        className="active:opacity-60"
                        hitSlop={6}
                        onPress={openSettings}
                        style={{ alignItems: "center", height: 40, justifyContent: "center", width: 40 }}
                        testID="runway-settings"
                    >
                        <HugeiconsIcon color={m3.onSurface} icon={Settings01Icon} size={22} strokeWidth={1.8} />
                    </Pressable>
                </View>
            </Stack.Toolbar.View>
        </Stack.Toolbar>
    );
}
