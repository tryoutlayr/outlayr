import { Button } from "panelui-native/components/button";

import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectionLogo } from "@/components/settings/connection-logo";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { onOffLabel } from "@/data/settings-core";
import { useWalletState } from "@/data/use-wallet-state";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { openShortcuts } from "./use-wallet-guide-launch";
import { HERO_LOGO, ShortcutOn } from "./wallet-parts";

const LINE_BREAKS = /\s*\n\s*/g;

export function BankNotifications() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const { lastNotification } = useWalletState(db);
    const openGuide = () => {
        router.push({ params: { path: "bank" }, pathname: "/settings/integrations/guide" });
    };

    const body = lastNotification ? (
        <>
            <SettingsCard>
                <ShortcutOn name={t("settings.wallet.bankShortcutName")} />
            </SettingsCard>
            <SettingsCard title={t("settings.wallet.lastNotification")}>
                <LinkRow
                    detail={lastNotification.text.replaceAll(LINE_BREAKS, " · ")}
                    title={lastNotification.amountText ?? t("settings.wallet.notificationUnread")}
                />
            </SettingsCard>
            <SettingsCard footer={t("settings.wallet.bankFooter")} title={t("settings.wallet.setupSection")}>
                <LinkRow noChevron onPress={openShortcuts} title={t("settings.wallet.open")} />
                <LinkRow onPress={openGuide} title={t("settings.wallet.bankGet")} />
            </SettingsCard>
        </>
    ) : (
        <>
            <SettingsCard>
                <LinkRow
                    detail={t("settings.wallet.bankLead")}
                    title={t("settings.wallet.bankSection")}
                    value={t(onOffLabel(false))}
                />
            </SettingsCard>
            <Button className="rounded-full" fullWidth onPress={openGuide} size="lg" variant="primary">
                {t("settings.wallet.bankGet")}
            </Button>
            <Text className="text-footnote text-muted px-1 pt-2">{t("settings.wallet.bankFooter")}</Text>
        </>
    );

    return (
        <AreaPage
            area="automation"
            header={
                <AreaCentered caption={t(lastNotification ? "settings.wallet.shortcutOn" : "settings.wallet.notSetUp")}>
                    <ConnectionLogo id="bankNotifications" size={HERO_LOGO} />
                </AreaCentered>
            }
            title={t("settings.wallet.bankSection")}
        >
            {body}
        </AreaPage>
    );
}
