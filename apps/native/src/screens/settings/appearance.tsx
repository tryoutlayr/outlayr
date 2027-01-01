import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { SwatchStrip } from "@/components/settings/swatch-strip";
import { ThemePicker } from "@/components/settings/theme-picker";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { HAPTICS_OPTIONS } from "@/data/settings-core";
import { appIconChoice } from "@/domain/app-icons";
import { offeredAccentValue } from "@/domain/material-accent";
import { useLanguage, useTranslation } from "@/i18n/context";
import { languageLabel } from "@/i18n/languages";
import { ACCENT_OPTIONS, DEFAULT_ACCENT_VALUE } from "@/lib/accent-options";
import { expectHandoff } from "@/lib/app-handoff";
import { alternateIconsSupported } from "@/lib/app-icon";
import { hasSystemLanguageSettings } from "@/lib/language-settings";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { openLanguageSettingsCommand } from "@/state/link-commands";
import { setBoolSettingCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { fireAtomCommand, useAtomAction } from "@/state/use-atom-action";
import { useIsDark } from "@/theme/use-is-dark";

import { AppIconRail } from "./app-icon-rail";
import { AppearancePreview } from "./appearance-preview";
import { useAppIconChoice } from "./use-app-icon-choice";

export function AppearanceSettings() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const setBool = useAtomAction(setBoolSettingCommand);
    const setNumber = useAtomAction(setNumberSettingCommand);
    const { state: settings } = useAppSettings();
    const scheme = useIsDark() ? "dark" : "light";
    const appIcon = useAppIconChoice();
    const haptics = HAPTICS_OPTIONS.find((option) => option.value === settings.get("haptics"));
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage
                    {...scroll}
                    area="appearance"
                    header={<AppearancePreview icon={appIconChoice(appIcon.active).slug} />}
                    title={t("settings.section.appearance")}
                >
                    <SettingsCard>
                        <RowAnchor id="colorScheme">
                            <ThemePicker
                                onChange={(next) => {
                                    setNumber({ db, key: "colorScheme", value: next });
                                }}
                                value={settings.get("colorScheme")}
                            />
                        </RowAnchor>
                    </SettingsCard>
                    <SettingsCard>
                        <RowAnchor id="accent">
                            <SwatchStrip
                                label={t("settings.row.theme")}
                                onChange={(next) => {
                                    setNumber({ db, key: "accentColor", value: next });
                                }}
                                options={ACCENT_OPTIONS.map((accent) => ({
                                    label: t(accent.label),
                                    swatch: accent[scheme],
                                    value: accent.value,
                                }))}
                                value={offeredAccentValue(
                                    settings.get("accentColor"),
                                    ACCENT_OPTIONS,
                                    DEFAULT_ACCENT_VALUE
                                )}
                            />
                        </RowAnchor>
                    </SettingsCard>
                    {alternateIconsSupported ? <AppIconRail {...appIcon} /> : null}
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
                            <LinkRow
                                icon="Vibrate"
                                onPress={() => router.push("/settings/haptics")}
                                title={t("settings.row.haptics")}
                                value={haptics ? t(haptics.label) : undefined}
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
