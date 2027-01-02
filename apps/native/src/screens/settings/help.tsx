import { useAtomSet } from "@effect/atom-react/Hooks";

import { LinkRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { APP_BUILD, APP_VERSION } from "@/lib/app-version";
import { legalUrl } from "@/lib/legal-url";
import { emailSupport, SUPPORT_EMAIL } from "@/lib/support-link";
import { usePageRouter } from "@/navigation/page-router";
import { replayPendingAtom } from "@/tour/tour-state";

import { HelpOri } from "./help-ori";

export function HelpSettings() {
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const setReplayPending = useAtomSet(replayPendingAtom);
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage
                    {...scroll}
                    area="help"
                    footer={`Outlayr ${APP_VERSION} (${APP_BUILD})`}
                    header={
                        <AreaPicture
                            art={<HelpOri />}
                            caption={t("settings.help.caption")}
                            title={t("settings.help.headline")}
                        />
                    }
                    title={t("settings.section.help")}
                >
                    <SettingsCard>
                        <RowAnchor id="contactSupport">
                            <LinkRow
                                detail={SUPPORT_EMAIL}
                                external
                                icon="Message01"
                                onPress={() => emailSupport(t("settings.support.subject"))}
                                title={t("settings.row.contactSupport")}
                            />
                        </RowAnchor>
                        <LinkRow
                            icon="Bulb"
                            onPress={() => router.push("/settings/suggest")}
                            title={t("settings.row.suggest")}
                        />
                        <RowAnchor id="tour">
                            <LinkRow
                                icon="MapsLocation01"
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
                    <SettingsCard>
                        <LinkRow
                            icon="InformationCircle"
                            onPress={() => router.push("/settings/about")}
                            title={t("nav.settings.about")}
                        />
                        <RowAnchor id="terms">
                            <LinkRow
                                external
                                icon="File01"
                                onPress={() => openInAppBrowser(legalUrl("terms", language))}
                                title={t("settings.row.terms")}
                            />
                        </RowAnchor>
                        <RowAnchor id="privacy">
                            <LinkRow
                                external
                                icon="Shield01"
                                onPress={() => openInAppBrowser(legalUrl("privacy", language))}
                                tint="green"
                                title={t("settings.row.privacy")}
                            />
                        </RowAnchor>
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}
