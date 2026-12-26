import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { SettingsSection } from "@/components/list/list-row";
import { SegmentMeter } from "@/components/segment-meter";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import { useAutologUsage } from "@/data/autolog-cap";
import { useCategoryBudgetCount } from "@/data/budgets";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { meterFill, monthlyResetDate } from "@/domain/free-plan";
import { paywallHref } from "@/domain/paywall-trigger";
import {
    freeLimitUsage,
    FREE_INSTALLMENT_APPS,
    FREE_PAYOFF_PLANS,
    FREE_ACCOUNTS,
    FREE_BUDGETS,
    FREE_CURRENCIES,
    FREE_FILLED_PER_MONTH,
} from "@/domain/pro-limits";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { SILENT } from "@/state/atom-command";
import { livePayoffPlanCountCommand } from "@/state/planning-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

export function LimitRow({
    detail,
    label,
    limit,
    onPress,
    segments,
    used,
}: {
    detail?: string;
    label: string;
    limit: number;
    onPress?: () => void;
    segments: number;
    used: number;
}) {
    const { full, filled } = meterFill(used, limit, segments);
    const body = (
        <View className="border-border flex-row items-center gap-3 border-b py-3.5">
            <View className="flex-1">
                <Text className="text-body text-foreground">{label}</Text>
                {detail ? <Text className="text-muted text-subtitle">{detail}</Text> : null}
            </View>
            <View className="w-24">
                <SegmentMeter filled={filled} full={full} segments={segments} />
            </View>
            <Text
                className={`text-body w-14 text-right font-mono tabular-nums ${full ? "text-tint" : "text-foreground"}`}
            >
                {`${used}/${limit}`}
            </Text>
        </View>
    );
    if (onPress === undefined) {
        return body;
    }
    return (
        <Pressable accessibilityRole="button" className="active:opacity-60" onPress={onPress}>
            {body}
        </Pressable>
    );
}

function PayoffLimit() {
    const db = useDatabase();
    const t = useTranslation();
    const [used, setUsed] = useState<number | null>(null);
    const read = useAtomAction(livePayoffPlanCountCommand, { onSuccess: setUsed }, SILENT);
    useOnMount(() => {
        read({ db, exceptAccountId: null });
    });
    return used === null ? null : (
        <LimitRow label={t("pro.compare.payoffs")} limit={FREE_PAYOFF_PLANS} segments={FREE_PAYOFF_PLANS} used={used} />
    );
}

export function FreePlanSection() {
    return useProLocked() ? <FreePlanRows /> : null;
}

export function FreePlanRows({ detailed = false }: { detailed?: boolean }) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const router = useRouter();
    const colors = useColors();
    const usage = freeLimitUsage(useAccounts(db));
    const pool = useAutologUsage(db);
    const budgetUsed = useCategoryBudgetCount(db);
    const now = useNow();
    const reset = formatSentenceDate(monthlyResetDate(now), language);
    const cta = (
        <Pressable
            accessibilityRole="link"
            className="flex-row items-center gap-1 active:opacity-60"
            onPress={() => router.push(paywallHref(detailed ? "usage" : "free_plan"))}
        >
            <Text className="text-tint text-subtitle font-sans-semibold">{t("settings.freePlan.cta")}</Text>
            <HugeiconsIcon color={colors.tint} icon={ArrowUpRight01Icon} size={14} strokeWidth={2.2} />
        </Pressable>
    );
    return (
        <SettingsSection accessory={cta} title={t("settings.freePlan.title")}>
            <LimitRow
                label={t("settings.freePlan.accounts")}
                limit={FREE_ACCOUNTS}
                segments={FREE_ACCOUNTS}
                used={usage.accounts}
            />
            {detailed ? null : (
                <LimitRow
                    detail={t("settings.usage.resets", { date: reset })}
                    label={t("settings.freePlan.pool")}
                    limit={FREE_FILLED_PER_MONTH}
                    onPress={() => router.push("/settings/usage")}
                    segments={FREE_FILLED_PER_MONTH}
                    used={pool.used}
                />
            )}
            <LimitRow
                label={t("settings.freePlan.currencies")}
                limit={FREE_CURRENCIES}
                segments={FREE_CURRENCIES}
                used={usage.currencies}
            />
            <LimitRow
                label={t("settings.freePlan.budgets")}
                limit={FREE_BUDGETS}
                segments={FREE_BUDGETS}
                used={budgetUsed}
            />
            {detailed ? (
                <>
                    <LimitRow
                        label={t("pro.row.installmentApps")}
                        limit={FREE_INSTALLMENT_APPS}
                        segments={FREE_INSTALLMENT_APPS}
                        used={usage.installmentApps}
                    />
                    <PayoffLimit />
                    <View className="border-border flex-row items-center justify-between gap-3 border-b py-3">
                        <Text className="text-body text-foreground flex-1">{t("pro.compare.profiles")}</Text>
                        <Text className="text-foreground font-sans-semibold">{t("pro.col.pro")}</Text>
                    </View>
                </>
            ) : null}
        </SettingsSection>
    );
}
