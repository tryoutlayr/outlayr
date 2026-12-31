import { useState } from "react";

import { AiConsentPromptSheet } from "@/components/ai-consent";
import { ToggleRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { BIOMETRIC_ICON, useBiometricLock } from "@/components/settings/biometric-lock";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useTranslation } from "@/i18n/context";
import { saveAiConsentCommand, setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { useBankEmailConsent } from "./bank-emails/use-bank-email-consent";

export function PrivacySettings() {
    const db = useDatabase();
    const t = useTranslation();
    const setBool = useAtomAction(setBoolSettingCommand);
    const saveAiConsent = useAtomAction(saveAiConsentCommand);
    const bankEmailConsent = useBankEmailConsent();
    const lock = useBiometricLock();
    const [asking, setAsking] = useState(false);
    const { state: settings } = useAppSettings();
    return (
        <>
            <RowFocus>
                {(scroll) => (
                    <AreaPage {...scroll} area="privacy" title={t("settings.section.privacy")}>
                        <SettingsCard>
                            <RowAnchor id="authentication">
                                <ToggleRow
                                    icon={BIOMETRIC_ICON}
                                    onValueChange={lock.setOn}
                                    title={t("settings.row.authentication")}
                                    value={lock.on}
                                />
                            </RowAnchor>
                        </SettingsCard>
                        <SettingsCard>
                            <RowAnchor id="sendToAi">
                                <ToggleRow
                                    icon="Sparkles"
                                    onValueChange={(next) => {
                                        if (next) {
                                            setAsking(true);
                                        } else {
                                            saveAiConsent({ allowed: false, db });
                                            bankEmailConsent.withdraw();
                                        }
                                    }}
                                    title={t("settings.row.sendToAi")}
                                    value={settings.get("aiConsentV2") || bankEmailConsent.given || asking}
                                />
                            </RowAnchor>
                            <RowAnchor id="shareAnalytics">
                                <ToggleRow
                                    icon="ChartBarIncreasing"
                                    onValueChange={(next) => {
                                        setBool({ db, key: "shareAnalytics", value: next });
                                    }}
                                    title={t("settings.row.shareAnalytics")}
                                    value={settings.get("shareAnalytics")}
                                />
                            </RowAnchor>
                            <RowAnchor id="shareCrashReports">
                                <ToggleRow
                                    detail={t("settings.row.shareCrashReportsDetail")}
                                    icon="Bug01"
                                    onValueChange={(next) => {
                                        setBool({ db, key: "shareCrashReports", value: next });
                                    }}
                                    title={t("settings.row.shareCrashReports")}
                                    value={settings.get("shareCrashReports")}
                                />
                            </RowAnchor>
                        </SettingsCard>
                    </AreaPage>
                )}
            </RowFocus>
            <AiConsentPromptSheet
                onAnswer={(allowed) => {
                    if (allowed) {
                        saveAiConsent({ allowed, db });
                    }
                    setAsking(false);
                }}
                open={asking}
            />
        </>
    );
}
