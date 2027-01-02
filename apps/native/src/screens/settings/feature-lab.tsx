import { ToggleRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useTranslation } from "@/i18n/context";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { HelpOri } from "./help-ori";

export function FeatureLab() {
    const db = useDatabase();
    const setBoolSetting = useAtomAction(setBoolSettingCommand);
    const t = useTranslation();
    const { state: settings } = useAppSettings();
    const { swapTimeLabel } = useDisplaySettings().state;
    const confetti = settings.get("confetti");
    const lineGraph = settings.get("logViewLineGraph");
    const budgetRows = settings.get("budgetViewStyle");

    return (
        <AreaPage
            area="help"
            header={<AreaPicture art={<HelpOri />} title={t("settings.featureLab.headline")} />}
            title={t("nav.settings.featureLab")}
        >
            <SettingsCard footer={t("settings.featureLab.confettiNote")} title={t("settings.featureLab.addingSection")}>
                <ToggleRow
                    icon="Party"
                    onValueChange={(next) => {
                        setBoolSetting({ db, key: "confetti", value: next });
                    }}
                    title={t("settings.featureLab.confetti")}
                    value={confetti}
                />
            </SettingsCard>

            <SettingsCard footer={t("settings.featureLab.experimental")} title={t("settings.featureLab.logSection")}>
                <ToggleRow
                    icon="ChartLine"
                    onValueChange={(next) => {
                        setBoolSetting({ db, key: "logViewLineGraph", value: next });
                    }}
                    title={t("settings.featureLab.lineGraph")}
                    value={lineGraph}
                />
            </SettingsCard>

            <SettingsCard
                footer={t("settings.featureLab.budgetRowsNote")}
                title={t("settings.featureLab.budgetsSection")}
            >
                <ToggleRow
                    icon="ListView"
                    onValueChange={(next) => {
                        setBoolSetting({ db, key: "budgetViewStyle", value: next });
                    }}
                    title={t("settings.featureLab.budgetRows")}
                    value={budgetRows}
                />
            </SettingsCard>

            <SettingsCard
                footer={t("settings.featureLab.swapTimeNote")}
                title={t("settings.featureLab.transactionRowsSection")}
            >
                <ToggleRow
                    icon="Clock01"
                    onValueChange={(next) => {
                        setBoolSetting({ db, key: "swapTimeLabel", value: next });
                    }}
                    tint="teal"
                    title={t("settings.featureLab.swapTime")}
                    value={swapTimeLabel}
                />
            </SettingsCard>
        </AreaPage>
    );
}
