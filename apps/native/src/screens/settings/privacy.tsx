import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { useBiometricLock, useBiometricName } from "@/components/settings/biometric-lock";
import { LockMark } from "@/components/settings/lock-mark";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { legalUrl } from "@/lib/legal-url";
import { saveAiConsentCommand, setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { useAiConsentQuestion } from "./ai-consent";
import { useBankEmailConsent } from "./bank-emails/use-bank-email-consent";

export function PrivacySettings() {
    const db = useDatabase();
    const t = useTranslation();
    const setBool = useAtomAction(setBoolSettingCommand);
    const saveAiConsent = useAtomAction(saveAiConsentCommand);
    const bankEmailConsent = useBankEmailConsent();
    const lock = useBiometricLock();
    const biometricName = useBiometricName();
    const { ask, asking } = useAiConsentQuestion();
    const { language } = useLanguage();
    const { state: settings } = useAppSettings();
    // The header states a fact, so it waits for the saved lock; the switch already moves while the phone asks.
    const locked = settings.get("biometricLock");
    const lockWords =
        biometricName === null
            ? {
                  row: t("settings.privacy.askFingerprint"),
                  status: t(locked ? "settings.privacy.onFingerprint" : "settings.privacy.offFingerprint"),
              }
            : {
                  row: t("settings.privacy.ask", { name: biometricName }),
                  status: t(locked ? "settings.privacy.on" : "settings.privacy.off", { name: biometricName }),
              };
    const fingerprint = biometricName !== "Face ID";
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage
                    {...scroll}
                    area="privacy"
                    header={
                        <AreaCentered title={lockWords.status}>
                            <LockMark fingerprint={fingerprint} on={locked} />
                        </AreaCentered>
                    }
                    title={t("settings.section.privacy")}
                >
                    <SettingsCard>
                        <RowAnchor id="authentication">
                            <ToggleRow
                                icon={fingerprint ? "FingerprintPattern" : "ScanFace"}
                                onValueChange={lock.setOn}
                                title={lockWords.row}
                                value={lock.on}
                            />
                        </RowAnchor>
                    </SettingsCard>
                    <SettingsCard title={t("settings.privacy.shares")}>
                        <RowAnchor id="sendToAi">
                            <ToggleRow
                                detail={t("settings.privacy.aiDetail")}
                                icon="Sparkles"
                                onValueChange={(next) => {
                                    if (next) {
                                        ask();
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
                    <SettingsCard>
                        <LinkRow
                            external
                            icon="Shield01"
                            onPress={() => openInAppBrowser(legalUrl("privacy", language))}
                            tint="green"
                            title={t("aiConsent.privacy")}
                        />
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}
