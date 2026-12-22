import { Stack, useRouter } from "expo-router";

import { useTranslation } from "@/i18n/context";
import { trackExploreItem } from "@/navigation/analytics";

export function RunwayToolbar() {
    const router = useRouter();
    const t = useTranslation();
    const openSettings = () => {
        trackExploreItem("settings", "gear");
        router.push("/settings");
    };
    return (
        <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button accessibilityLabel={t("nav.tools")} onPress={() => router.push("/tools")}>
                {t("nav.tools")}
            </Stack.Toolbar.Button>
            <Stack.Toolbar.Button accessibilityLabel={t("runway.openSettings")} onPress={openSettings}>
                <Stack.Toolbar.Icon sf="gearshape" />
            </Stack.Toolbar.Button>
        </Stack.Toolbar>
    );
}
