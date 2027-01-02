import { useRouter } from "expo-router";
import { Platform } from "react-native";

import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AccentSwatches } from "@/components/settings/accent-swatches";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SegmentedRow } from "@/components/settings/segmented-row";
import { SettingsCard } from "@/components/settings/settings-card";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { ThemePicker } from "@/components/settings/theme-picker";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { HAPTICS_OPTIONS } from "@/data/settings-core";
import { appIconLabel } from "@/domain/app-icons";
import { offeredAccentValue } from "@/domain/material-accent";
import { useLanguage, useTranslation } from "@/i18n/context";
import { languageLabel } from "@/i18n/languages";
import { ACCENT_OPTIONS, DEFAULT_ACCENT_VALUE } from "@/lib/accent-options";
import { expectHandoff } from "@/lib/app-handoff";
import { alternateIconsSupported, useAppIcon } from "@/lib/app-icon";
import { hasSystemLanguageSettings } from "@/lib/language-settings";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { openLanguageSettingsCommand } from "@/state/link-commands";
import { setBoolSettingCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { fireAtomCommand, useAtomAction } from "@/state/use-atom-action";
import { THEME_DISPLAY_OPTIONS } from "@/theme/theme-preference";
import { useIsDark } from "@/theme/use-is-dark";

const HAPTICS_ICON: SettingsIconName = Platform.OS === "android" ? "Vibrate" : "Hand";

export function AppearanceSettings() {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const setBool = useAtomAction(setBoolSettingCommand);
    const setNumber = useAtomAction(setNumberSettingCommand);
    const { state: settings } = useAppSettings();
    const scheme = useIsDark() ? "dark" : "light";
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage {...scroll} area="appearance" title={t("settings.section.appearance")}>
                    <SettingsCard>
                        <RowAnchor id="colorScheme">
                            <ThemePicker
                                onChange={(next) => {
                                    setNumber({ db, key: "colorScheme", value: next });
                                }}
                                options={THEME_DISPLAY_OPTIONS.map((option) => ({
                                    label: t(option.label),
                                    value: option.value,
                                }))}
                                value={settings.get("colorScheme")}
                            />
                        </RowAnchor>
                        <RowAnchor id="accent">
                            <AccentSwatches
                                icon="SwatchBook"
                                onChange={(next) => {
                                    setNumber({ db, key: "accentColor", value: next });
                                }}
                                options={ACCENT_OPTIONS.map((accent) => ({
                                    label: t(accent.label),
                                    swatch: accent[scheme],
                                    value: accent.value,
                                }))}
                                title={t("settings.row.theme")}
                                value={offeredAccentValue(
                                    settings.get("accentColor"),
                                    ACCENT_OPTIONS,
                                    DEFAULT_ACCENT_VALUE
                                )}
                            />
                        </RowAnchor>
                        {alternateIconsSupported ? <AppIconRow /> : null}
                    </SettingsCard>
                    <SettingsCard>
                        {hasSystemLanguageSettings() ? (
                            <RowAnchor id="language">
                                <LinkRow
                                    external
                                    icon="Languages"
                                    onPress={() => {
                                        expectHandoff();
                                        fireAtomCommand(
                                            appAtomRegistry,
                                            openLanguageSettingsCommand,
                                            undefined,
                                            {},
                                            SILENT
                                        );
                                    }}
                                    title={t("settings.row.language")}
                                    value={languageLabel(language)}
                                />
                            </RowAnchor>
                        ) : null}
                        <RowAnchor id="haptics">
                            <SegmentedRow
                                icon={HAPTICS_ICON}
                                onChange={(next) => {
                                    setNumber({ db, key: "haptics", value: next });
                                }}
                                options={HAPTICS_OPTIONS.map((option) => ({
                                    label: t(option.label),
                                    note: t(option.note),
                                    value: option.value,
                                }))}
                                title={t("settings.row.haptics")}
                                value={settings.get("haptics")}
                            />
                        </RowAnchor>
                        <RowAnchor id="animatedCharts">
                            <ToggleRow
                                icon="ChartLine"
                                onValueChange={(next) => {
                                    setBool({ db, key: "animatedCharts", value: next });
                                }}
                                title={t("settings.row.animatedCharts")}
                                value={settings.get("animatedCharts")}
                            />
                        </RowAnchor>
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}

function AppIconRow() {
    const router = useRouter();
    const t = useTranslation();
    const { active } = useAppIcon();
    return (
        <LinkRow
            icon="Smartphone"
            onPress={() => router.push("/settings/app-icon")}
            title={t("settings.row.appIcon")}
            value={t(appIconLabel(active))}
        />
    );
}
