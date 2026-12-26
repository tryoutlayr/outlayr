import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import type { SoldTier } from "@outlayr/money/pro-catalog";
import { View } from "react-native";

import { Text } from "@/components/text";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import {
    FREE_ACCOUNTS,
    FREE_BUDGETS,
    FREE_CURRENCIES,
    FREE_FILLED_PER_MONTH,
    FREE_INSTALLMENT_APPS,
    FREE_PAYOFF_PLANS,
    FREE_PROFILES,
} from "@/domain/pro-limits";
import { useLanguage, useTranslation } from "@/i18n/context";

import { PAYWALL } from "./paywall-palette";

export function TrialTimeline({ days, price }: { days: number; price: string }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const charge = new Date(useNow());
    charge.setDate(charge.getDate() + days);
    return (
        <View className="flex-row items-center gap-3">
            <View className="shrink">
                <Text className="font-sans-bold text-body" style={{ color: PAYWALL.ink }}>
                    {t("common.today")}
                </Text>
                <Text className="text-subtitle" style={{ color: PAYWALL.muted }}>
                    {t("pro.compare.starts")}
                </Text>
            </View>
            <View className="h-px min-w-4 flex-1" style={{ backgroundColor: PAYWALL.radio }} />
            <View className="shrink items-end">
                <Text className="font-sans-bold text-body" style={{ color: PAYWALL.ink }}>
                    {formatSentenceDate(charge, language)}
                </Text>
                <Text className="text-subtitle text-right" style={{ color: PAYWALL.muted }}>
                    {t("pro.compare.charge", { price })}
                </Text>
            </View>
        </View>
    );
}

export function PlanComparison({ tier }: { tier: SoldTier | null }) {
    const t = useTranslation();
    const banking = tier === "pro_banking";
    const tierLabel = t(banking ? "pro.v2.tile.proBanking" : "pro.col.pro");
    const rows = [
        [t("pro.compare.month"), FREE_FILLED_PER_MONTH],
        [t("pro.compare.scans"), FREE_CAPTURES],
        [t("settings.freePlan.accounts"), FREE_ACCOUNTS],
        [t("settings.freePlan.currencies"), FREE_CURRENCIES],
        [t("settings.freePlan.budgets"), FREE_BUDGETS],
        [t("pro.row.installmentApps"), FREE_INSTALLMENT_APPS],
        [t("pro.compare.payoffs"), FREE_PAYOFF_PLANS],
        [t("pro.compare.profiles"), FREE_PROFILES],
    ] as const;
    return (
        <View>
            <Text className="text-subtitle pb-2" style={{ color: PAYWALL.muted }}>
                {t("pro.compare.bankOnly")}
            </Text>
            <View className="flex-row items-end gap-2 py-2">
                <Text className="text-subtitle font-sans-bold flex-1" style={{ color: PAYWALL.ink }}>
                    {t("pro.compare.includes")}
                </Text>
                <Text className="text-subtitle font-sans-bold w-16 text-right" style={{ color: PAYWALL.ink }}>
                    {t("pro.col.free")}
                </Text>
                <Text className="text-subtitle font-sans-bold w-24 text-right" style={{ color: PAYWALL.ink }}>
                    {tierLabel}
                </Text>
            </View>
            {rows.map(([label, count], index) => (
                <View key={label}>
                    <View
                        accessible
                        accessibilityLabel={`${label}, ${t("pro.col.free")}: ${count}, ${tierLabel}: ${t("pro.value.unlimited")}`}
                        className="flex-row items-center gap-2 border-t py-1.5"
                        style={{ borderColor: PAYWALL.line }}
                    >
                        <Text className="text-subtitle flex-1" style={{ color: PAYWALL.ink }}>
                            {label}
                        </Text>
                        <Text className="text-subtitle w-16 text-right tabular-nums" style={{ color: PAYWALL.ink }}>
                            {count}
                        </Text>
                        <Text className="text-title font-sans-bold w-24 text-right" style={{ color: PAYWALL.ink }}>
                            ∞
                        </Text>
                    </View>
                    {index === 1 ? (
                        <Text className="text-caption pb-2" style={{ color: PAYWALL.muted }}>
                            {t("settings.usage.both")}
                        </Text>
                    ) : null}
                </View>
            ))}
            <View className="flex-row items-center gap-2 border-t py-1.5" style={{ borderColor: PAYWALL.line }}>
                <Text className="text-subtitle flex-1" style={{ color: PAYWALL.ink }}>
                    {t("pro.compare.bank")}
                </Text>
                <Text className="text-subtitle w-16 text-right" style={{ color: PAYWALL.ink }}>
                    {t("pro.compare.no")}
                </Text>
                <Text className="text-subtitle w-24 text-right" style={{ color: PAYWALL.ink }}>
                    {t(banking ? "pro.compare.yes" : "pro.compare.no")}
                </Text>
            </View>
            <Text className="text-subtitle pt-2" style={{ color: PAYWALL.muted }}>
                {t("pro.compare.wait")}
            </Text>
        </View>
    );
}
