import { merchantKey } from "@outlayr/money/merchant-key";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { FilledButton } from "@/components/filled-button";
import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectedLogos } from "@/components/settings/connected-logos";
import { BankLogo, ConnectionLogo } from "@/components/settings/connection-logo";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { onOffLabel } from "@/data/settings-core";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { posthog } from "@/lib/posthog";
import { purchaseListener } from "@/lib/purchase-listener";
import type { PurchaseSender } from "@/lib/purchase-listener";
import { usePurchaseListener } from "@/lib/use-purchase-listener";
import type { ListenerState } from "@/lib/use-purchase-listener";
import type { Wallet as IosWallet } from "@/screens/settings/wallet";

import { SourceRow } from "./source-row";
import { LastEntry } from "./wallet-parts";

const LOGO = 44;
const WALLET = "com.google.android.apps.walletnfcrel";

function openSettings() {
    purchaseListener?.openSettings();
}

/** Google Wallet and one bank: the app that is on, else a bank's glyph. */
function SourceLogos({ apps }: { apps: readonly PurchaseSender[] }) {
    const bank = apps.find((app) => app.on && app.packageName !== WALLET);
    return (
        <ConnectedLogos
            logos={[
                { id: "wallet", logo: <ConnectionLogo id="googleWallet" size={LOGO} /> },
                { id: "bank", logo: <BankLogo institution={merchantKey(bank?.label ?? "")} size={LOGO} /> },
            ]}
        />
    );
}

function sourcesCaption(listener: ListenerState, t: TranslateFn): string {
    if (listener.enabled && listener.allowed.size === 0) {
        return t("settings.hub.state.paused");
    }
    const on = listener.enabled ? listener.senders.filter((sender) => sender.on) : [];
    const appCount = on.filter((sender) => sender.from === null).length;
    const senderCount = on.length - appCount;
    const apps = t("settings.wallet.appsOn", { count: appCount });
    const senders = t("settings.wallet.sendersCount", { count: senderCount });
    if (appCount > 0 && senderCount > 0) {
        return t("settings.wallet.appsAndSenders", { apps, senders });
    }
    if (on.length > 0) {
        return appCount > 0 ? apps : senders;
    }
    return t("settings.wallet.automatic");
}

export const Wallet: typeof IosWallet = () => {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const [listener, refreshListener] = usePurchaseListener();
    const lastEntry = useMeta(db, "lastWalletEntry");
    const apps = listener.senders.filter((sender) => sender.from === null);
    const texts = listener.senders.filter((sender) => sender.from !== null);
    const textsOn = texts.filter((sender) => sender.on);

    const toggle = (packageName: string, on: boolean) => {
        const next = new Set(listener.allowed);
        if (on) {
            next.add(packageName);
        } else {
            next.delete(packageName);
        }
        purchaseListener?.setApps([...next]);
        posthog?.setPersonProperties({ autolog_enabled: next.size > 0 });
        posthog?.capture("setting_changed", { enabled: on, setting: "autologApp" });
        refreshListener();
    };

    const openGuide = () => {
        router.push({ params: { path: "android" }, pathname: "/settings/integrations/guide" });
    };
    const textsGuide =
        listener.messagesApp === null ? null : (
            <LinkRow
                onPress={() => router.push({ params: { path: "texts" }, pathname: "/settings/integrations/guide" })}
                title={t("settings.wallet.guide.textsTitle")}
            />
        );
    const lead = (
        <Text className="text-body text-m3-on-surface px-1 pt-2 pb-5 leading-snug">
            {t("settings.wallet.androidLead")}
        </Text>
    );

    const access = (
        <>
            {lead}
            <FilledButton label={t("settings.wallet.allowAccess")} onPress={openGuide} />
            <Text className="text-footnote text-m3-on-surface-variant px-1 pt-3 pb-5">
                {t("settings.wallet.allowAccessDetail")}
            </Text>
            {textsGuide ? <SettingsCard>{textsGuide}</SettingsCard> : null}
        </>
    );

    const sources = (
        <>
            {lastEntry ? <LastEntry db={db} txId={lastEntry.txId} /> : lead}

            <SettingsCard
                footer={listener.senders.length > 0 ? t("settings.wallet.sourcesFooter") : undefined}
                title={t("settings.wallet.sourcesSection")}
            >
                {listener.senders.length === 0 ? <LinkRow title={t("settings.wallet.noSources")} /> : null}
                {apps.map((sender) => (
                    <SourceRow
                        key={sender.packageName}
                        label={sender.label}
                        lines={1}
                        on={sender.on}
                        onToggle={(on) => toggle(sender.packageName, on)}
                        text={sender.text}
                    />
                ))}
                {texts.length > 0 ? (
                    <LinkRow
                        detail={textsOn.map((sender) => sender.from).join(", ")}
                        onPress={() => router.push("/settings/integrations/messages")}
                        title={t("settings.wallet.messages")}
                        value={t("settings.wallet.sendersOn", {
                            on: String(textsOn.length),
                            total: String(texts.length),
                        })}
                    />
                ) : null}
            </SettingsCard>

            <View className="pt-2.5">
                <SettingsCard>
                    <LinkRow onPress={openGuide} title={t("settings.wallet.guide.androidTitle")} />
                    {textsGuide}
                    <LinkRow
                        onPress={openSettings}
                        title={t("settings.wallet.accessRow")}
                        value={t(onOffLabel(true))}
                    />
                </SettingsCard>
            </View>
        </>
    );

    return (
        <AreaPage
            area="automation"
            header={
                <AreaCentered caption={sourcesCaption(listener, t)}>
                    <SourceLogos apps={listener.enabled ? apps : []} />
                </AreaCentered>
            }
            title={t("nav.settings.wallet")}
        >
            {listener.enabled ? sources : access}
        </AreaPage>
    );
};
