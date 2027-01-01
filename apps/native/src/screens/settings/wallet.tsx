import { Button } from "panelui-native/components/button";
import { View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectionLogo } from "@/components/settings/connection-logo";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { onOffLabel } from "@/data/settings-core";
import { useNow } from "@/data/use-now";
import { useWalletState } from "@/data/use-wallet-state";
import type { Database } from "@/db/client";
import type { LastWalletEntry } from "@/domain/meta-values";
import { useLanguage, useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { momentInWords } from "./connections";
import { openShortcuts } from "./use-wallet-guide-launch";
import { WalletCards } from "./wallet-cards";
import { HAS_SHARED_SHORTCUT, resolveWalletGuidePath } from "./wallet-guide";
import { HERO_LOGO, LastEntry, ShortcutOn } from "./wallet-parts";

export function Wallet() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const { added, applePayOn: working, lastEntry, lastRunAt } = useWalletState(db);
    // `added` is only set by the shared link, so an older inline setup stays inline.
    const linked = HAS_SHARED_SHORTCUT && added;
    const guidePath = resolveWalletGuidePath(linked || (HAS_SHARED_SHORTCUT && !working));
    const openGuide = () => {
        router.push({ params: { path: guidePath }, pathname: "/settings/integrations/guide" });
    };
    const guideTitle = t(linked ? "settings.wallet.getAgain" : "settings.wallet.guide.row");

    const renderSetup = () => {
        if (working) {
            return (
                <>
                    <Proof db={db} lastEntry={lastEntry} lastRunAt={lastRunAt} />
                    <WalletCards db={db} />
                    <SettingsCard title={t("settings.wallet.guide.shortcut")}>
                        <ShortcutOn name={linked ? t("settings.wallet.shortcutName") : undefined} />
                        <LinkRow icon="ArrowUpRight01" onPress={openShortcuts} title={t("settings.wallet.open")} />
                        <LinkRow icon="Download04" onPress={openGuide} title={guideTitle} />
                    </SettingsCard>
                </>
            );
        }
        const lastPush = lastEntry ? <LastEntry db={db} txId={lastEntry.txId} /> : null;
        if (HAS_SHARED_SHORTCUT && !added) {
            return (
                <>
                    {lastPush}
                    <SettingsCard>
                        <LinkRow
                            detail={t("settings.wallet.lead")}
                            title={t("nav.settings.wallet")}
                            value={t(onOffLabel(false))}
                        />
                    </SettingsCard>
                    <Button className="rounded-full" fullWidth onPress={openGuide} size="lg" variant="primary">
                        {t("settings.wallet.get")}
                    </Button>
                    <Text className="text-footnote text-muted px-1 pt-2">{t("settings.wallet.getDetail")}</Text>
                </>
            );
        }
        return (
            <>
                <SettingsCard title={t("settings.wallet.stepsSection")}>
                    <LinkRow
                        detail={t(
                            linked ? "settings.wallet.automationDetail" : "settings.wallet.automationDetailInline"
                        )}
                        onPress={openGuide}
                        title={guideTitle}
                    />
                </SettingsCard>
                <View className="pb-2.5">
                    <Button className="rounded-full" fullWidth onPress={openShortcuts} size="lg" variant="primary">
                        {t("settings.wallet.open")}
                    </Button>
                </View>
                {lastPush}
                <SettingsCard title={lastPush ? undefined : t("settings.wallet.lastSection")}>
                    <LinkRow detail={t("settings.wallet.tryIt")} title={t("settings.wallet.nothingYet")} />
                </SettingsCard>
            </>
        );
    };

    return (
        <AreaPage
            area="automation"
            header={
                <AreaCentered caption={t("settings.wallet.payAndLog")}>
                    <ConnectionLogo id="applePay" size={HERO_LOGO} />
                </AreaCentered>
            }
            title={t("nav.settings.wallet")}
        >
            {renderSetup()}
        </AreaPage>
    );
}

/** The shortcut has run. Without an entry, say so: it also runs for a declined card. */
function Proof({
    db,
    lastEntry,
    lastRunAt,
}: {
    db: Database;
    lastEntry: LastWalletEntry | null;
    lastRunAt: number | null;
}) {
    if (lastEntry) {
        return <LastEntry db={db} txId={lastEntry.txId} />;
    }
    return lastRunAt === null ? null : <RanOnly at={lastRunAt} />;
}

function RanOnly({ at }: { at: number }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const when = momentInWords(at, { language, now: useNow(), t, use24Hour });
    return (
        <SettingsCard title={t("settings.wallet.lastSection")}>
            <LinkRow detail={t("settings.wallet.ranAt", { when })} title={t("settings.wallet.nothingLogged")} />
        </SettingsCard>
    );
}
