import { View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { useArea } from "@/components/settings/area-context";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectedLogos } from "@/components/settings/connected-logos";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { posthog } from "@/lib/posthog";
import { purchaseListener } from "@/lib/purchase-listener";
import { usePurchaseListener } from "@/lib/use-purchase-listener";
import { usePageRouter } from "@/navigation/page-router";

import { SourceRow } from "./source-row";

const CHIP = 44;

/** A sender has no logo, so its own name stands in for one. */
function SenderChip({ name }: { name: string }) {
    const { ink } = useArea();
    return (
        <View className="bg-settings-card max-w-28 justify-center rounded-xl px-2.5" style={{ height: CHIP }}>
            <Text
                allowFontScaling={false}
                className="text-body font-sans-bold"
                numberOfLines={1}
                style={{ color: ink }}
            >
                {name}
            </Text>
        </View>
    );
}

export function MessageSenders() {
    const router = usePageRouter();
    const t = useTranslation();
    const [listener, refreshListener] = usePurchaseListener();
    const texts = listener.senders.flatMap((sender) =>
        sender.from === null ? [] : [{ ...sender, from: sender.from }]
    );
    const on = texts.filter((sender) => sender.on);

    const toggle = (from: string, next: boolean) => {
        purchaseListener?.setSender(from, next);
        posthog?.capture("setting_changed", { enabled: next, setting: "autologSender" });
        refreshListener();
    };

    return (
        <AreaPage
            area="automation"
            header={
                <AreaCentered caption={t("settings.wallet.sendersOnOf", { count: texts.length, on: on.length })}>
                    <ConnectedLogos
                        logos={(on.length > 0 ? on : texts)
                            .slice(0, 2)
                            .map(({ from }) => ({ id: from, logo: <SenderChip name={from} /> }))}
                    />
                </AreaCentered>
            }
            title={t("settings.wallet.messages")}
        >
            <SettingsCard footer={t("settings.wallet.sendersFooter")} title={t("settings.wallet.sendersSection")}>
                {texts.map((sender) => (
                    <SourceRow
                        key={sender.from}
                        label={sender.from}
                        lines={2}
                        on={sender.on}
                        onToggle={(next) => toggle(sender.from, next)}
                        text={sender.text}
                    />
                ))}
            </SettingsCard>
            {listener.messagesApp === null ? null : (
                <View className="pt-2.5">
                    <SettingsCard>
                        <LinkRow
                            onPress={() =>
                                router.push({ params: { path: "texts" }, pathname: "/settings/integrations/guide" })
                            }
                            title={t("settings.wallet.guide.row")}
                        />
                    </SettingsCard>
                </View>
            )}
        </AreaPage>
    );
}
