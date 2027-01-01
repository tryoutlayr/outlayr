import { useRouter } from "expo-router";
import { View } from "react-native";

import { ContentSheet } from "@/components/content-sheet";
import { ChoiceRow } from "@/components/list/list-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { HAPTICS_OPTIONS } from "@/data/settings-core";
import { useTranslation } from "@/i18n/context";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function HapticsSheet() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const setNumber = useAtomAction(setNumberSettingCommand);
    const chosen = useAppSettings().state.get("haptics");
    return (
        <ContentSheet closePlacement="right" title={t("settings.row.haptics")}>
            {/* iOS blurs what starts right under the sheet's title. */}
            <View className="ios:pt-5">
                <SettingsCard>
                    {HAPTICS_OPTIONS.map(({ label, note, value }) => (
                        <ChoiceRow
                            detail={t(note)}
                            key={value}
                            label={t(label)}
                            onPress={() => {
                                setNumber({ db, key: "haptics", value });
                                router.back();
                            }}
                            selected={value === chosen}
                        />
                    ))}
                </SettingsCard>
            </View>
        </ContentSheet>
    );
}
