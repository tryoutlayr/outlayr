import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { RowAmount } from "@/components/amount-text";
import { OutlayrLogo } from "@/components/settings/connection-logo";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { bankTextSample } from "@/domain/bank-text-sample";
import { useTranslation } from "@/i18n/context";
import { useAreaColors } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

function EnabledSwitch() {
    const colors = useColors();
    return (
        <View className="bg-tint h-8 w-13 justify-center rounded-full px-1">
            <View className="bg-background ml-auto size-6 items-center justify-center rounded-full">
                <HugeiconsIcon color={colors.tint} icon={Tick02Icon} size={16} strokeWidth={2.5} />
            </View>
        </View>
    );
}

/** Words on the coloured stage, over the card. */
function StageTitle({ children }: { children: string }) {
    const { ink } = useAreaColors("automation");
    return (
        <Text className="text-body font-sans-bold px-1" style={{ color: ink }}>
            {children}
        </Text>
    );
}

function StageRow({ children, title }: { children: ReactNode; title: string }) {
    return (
        <View className="border-separator min-h-13 flex-row items-center gap-2 border-t py-2">
            <Text className="text-foreground text-body font-sans-medium flex-1">{title}</Text>
            {children}
        </View>
    );
}

function StageCard({ children }: { children: ReactNode }) {
    return (
        <View className="bg-settings-card overflow-hidden rounded-[20px] px-4">
            {/* The card's edge cuts off the first row's line. */}
            <View className="-mt-px">{children}</View>
        </View>
    );
}

function AccessVisual() {
    const t = useTranslation();
    return (
        <View className="flex-1 justify-center gap-3 px-4">
            <View className="flex-row items-center gap-2">
                <OutlayrLogo size={32} />
                <StageTitle>Outlayr</StageTitle>
            </View>
            <StageCard>
                <StageRow title={t("settings.wallet.allowAccess")}>
                    <EnabledSwitch />
                </StageRow>
            </StageCard>
        </View>
    );
}

function AppsVisual() {
    const t = useTranslation();
    return (
        <View className="flex-1 justify-center gap-2 px-4">
            <StageTitle>{t("settings.wallet.sourcesSection")}</StageTitle>
            <StageCard>
                <StageRow title="Google Wallet">
                    <EnabledSwitch />
                </StageRow>
                <StageRow title={t("settings.wallet.guide.bankApp")}>
                    <EnabledSwitch />
                </StageRow>
            </StageCard>
        </View>
    );
}

function SendersVisual() {
    const t = useTranslation();
    return (
        <View className="flex-1 justify-center gap-2 px-4">
            <StageTitle>{t("settings.wallet.messages")}</StageTitle>
            <StageCard>
                <StageRow title="1234">
                    <EnabledSwitch />
                </StageRow>
            </StageCard>
        </View>
    );
}

const sample = bankTextSample(new Date(0));

function LogVisual({ texts = false }: { texts?: boolean }) {
    const t = useTranslation();
    const db = useDatabase();
    const currency = useGlobalCurrency(db);
    const colors = useColors();
    return (
        <View className="flex-1 justify-center gap-2 px-4">
            <StageTitle>{t("nav.tab.log")}</StageTitle>
            <View className="bg-settings-card min-h-14 flex-row items-center gap-2 rounded-[20px] px-4 py-2">
                <HugeiconsIcon color={colors.income} icon={Tick02Icon} size={20} strokeWidth={2.4} />
                <Text className="text-foreground text-body font-sans-medium flex-1" numberOfLines={1}>
                    {texts ? sample.name : t("settings.wallet.guide.purchase")}
                </Text>
                <RowAmount
                    amount={texts ? sample.amount : 12}
                    code={texts ? sample.currency : currency}
                    income={texts}
                    isFuture={false}
                />
            </View>
        </View>
    );
}

function TextLogVisual() {
    return <LogVisual texts />;
}

export const notificationChapters = [
    {
        direction: "settings.wallet.guide.accessDirection",
        label: "settings.wallet.guide.access",
        title: "settings.wallet.accessRow",
        visual: AccessVisual,
    },
    {
        direction: "settings.wallet.guide.appsDirection",
        label: "settings.wallet.guide.apps",
        title: "settings.wallet.guide.bankPickTitle",
        visual: AppsVisual,
    },
    {
        direction: "settings.wallet.guide.logDirection",
        label: "nav.tab.log",
        title: "settings.wallet.guide.linkedCheckTitle",
        visual: LogVisual,
    },
] as const;

export const textChapters = [
    {
        ...notificationChapters[0],
        direction: "settings.wallet.guide.textAccessDirection",
    },
    {
        direction: "settings.wallet.guide.senderDirection",
        label: "settings.wallet.sendersSection",
        title: "settings.wallet.guide.chooseSenders",
        visual: SendersVisual,
    },
    {
        direction: "settings.wallet.guide.textLogDirection",
        label: "nav.tab.log",
        title: "settings.wallet.guide.checkLog",
        visual: TextLogVisual,
    },
] as const;
