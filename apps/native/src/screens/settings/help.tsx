import { useAtomSet } from "@effect/atom-react/Hooks";
import { useRouter } from "expo-router";

import { LinkRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsFooterLinks } from "@/components/settings/settings-footer-links";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { APP_BUILD, APP_VERSION } from "@/lib/app-version";
import { legalUrl } from "@/lib/legal-url";
import { emailSupport } from "@/lib/support-link";
import { replayPendingAtom } from "@/tour/tour-state";

export function HelpSettings() {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const setReplayPending = useAtomSet(replayPendingAtom);
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage {...scroll} area="help" title={t("settings.section.help")}>
                    <SettingsCard>
                        <RowAnchor id="contactSupport">
                            <LinkRow
                                icon="Lifebuoy"
                                onPress={() => emailSupport(t("settings.support.subject"))}
                                title={t("settings.row.contactSupport")}
                            />
                        </RowAnchor>
                        <LinkRow
                            icon="Lightbulb"
                            onPress={() => router.push("/settings/suggest")}
                            title={t("settings.row.suggest")}
                        />
                        <RowAnchor id="tour">
                            <LinkRow
                                icon="Tap01"
                                onPress={() => {
                                    setReplayPending(true);
                                    router.dismissTo("/");
                                }}
                                title={t("settings.row.tour")}
                            />
                        </RowAnchor>
                        <LinkRow
                            icon="FlaskConical"
                            onPress={() => router.push("/settings/feature-lab")}
                            title={t("settings.row.featureLab")}
                        />
                    </SettingsCard>
                    <RowAnchor id="privacy">
                        <RowAnchor id="terms">
                            <SettingsFooterLinks
                                onCredits={() => router.push("/settings/about")}
                                onPrivacy={() => openInAppBrowser(legalUrl("privacy", language))}
                                onTerms={() => openInAppBrowser(legalUrl("terms", language))}
                                version={`Outlayr ${APP_VERSION} (${APP_BUILD})`}
                            />
                        </RowAnchor>
                    </RowAnchor>
                </AreaPage>
            )}
        </RowFocus>
    );
}
