import { SITE_URL } from "@outlayr/shared/urls";
import { Share, View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { OutlayrMark } from "@/components/outlayr-mark";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { LogoTile } from "@/components/settings/logo-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { expectHandoff, openInAppBrowser } from "@/lib/app-handoff";
import { APP_VERSION } from "@/lib/app-version";
import { openWebLink } from "@/lib/web-link";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { openStoreReviewCommand } from "@/state/link-commands";
import { fireAtomCommand } from "@/state/use-atom-action";

const WEB_APP = "https://app.tryoutlayr.com";
const X_PROFILE = "https://x.com/tryoutlayr";
const OUTLAYR_REPO = "https://github.com/tryoutlayr/outlayr";
const DIME_REPO = "https://github.com/rafsoh/dimeApp";
const GPL_LICENSE = "https://www.gnu.org/licenses/gpl-3.0.html";

export function About() {
    const t = useTranslation();
    const router = usePageRouter();
    return (
        <AreaPage
            area="help"
            header={
                <AreaPicture
                    art={
                        <LogoTile background="#f2efe8" size={58}>
                            <OutlayrMark color="#17150f" size={37} />
                        </LogoTile>
                    }
                    caption={t("settings.about.version", { version: APP_VERSION })}
                    title={t("settings.about.outlayr")}
                />
            }
            title={t("nav.settings.about")}
        >
            <Text className="text-caption text-foreground px-1 pt-1.5 pb-3">{t("settings.about.intro")}</Text>

            <SettingsCard title={t("settings.about.outlayr")}>
                <LinkRow
                    external
                    onPress={() => {
                        fireAtomCommand(appAtomRegistry, openStoreReviewCommand, undefined, {}, SILENT);
                    }}
                    title={t("settings.row.rate")}
                />
                <LinkRow
                    external
                    onPress={() => {
                        expectHandoff();
                        Share.share({
                            message: t("settings.share.message", { url: SITE_URL }),
                            url: SITE_URL,
                        });
                    }}
                    title={t("settings.row.share")}
                />
                <LinkRow external onPress={() => openWebLink(WEB_APP)} title={t("settings.row.useWeb")} />
                <LinkRow external onPress={() => openWebLink(X_PROFILE)} title={t("settings.row.followX")} />
            </SettingsCard>

            <SettingsCard title={t("settings.about.links")}>
                <LinkRow
                    external
                    onPress={() => openInAppBrowser(OUTLAYR_REPO)}
                    title={t("settings.about.outlayrRepo")}
                />
                <LinkRow external onPress={() => openInAppBrowser(DIME_REPO)} title={t("settings.about.dimeRepo")} />
                <LinkRow external onPress={() => openInAppBrowser(GPL_LICENSE)} title={t("settings.about.gplLink")} />
                <LinkRow
                    onPress={() => router.push("/settings/licenses")}
                    title={t("settings.about.openSourceLicenses")}
                />
            </SettingsCard>

            <View className="gap-1.5 px-1 pt-1">
                <Text
                    accessibilityRole="header"
                    className="text-caption font-sans-bold ios:text-muted android:text-m3-primary"
                >
                    {t("settings.about.licenceHeading")}
                </Text>
                <Text className="text-footnote text-muted">{t("settings.about.fork")}</Text>
                <Text className="text-footnote text-muted">{t("settings.about.copyright")}</Text>
                <Text className="text-footnote text-muted">{t("settings.about.warranty")}</Text>
            </View>
        </AreaPage>
    );
}
