import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import { useAutologUsage } from "@/data/autolog-cap";
import { useCategoryBudgetCount } from "@/data/budgets";
import { formatSentenceDate } from "@/domain/dates";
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
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { livePayoffPlanCountCommand } from "@/state/planning-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const ANDROID = Platform.OS === "android";

function Meter({ limit, used, wide }: { limit: number; used: number; wide: boolean }) {
    const t = useTranslation();
    return (
        <View className={cn("gap-1", wide ? "w-full" : "min-w-[78px] items-end")}>
            <Text className="text-caption font-sans-bold text-foreground tabular-nums">
                {t("pro.setup.count", { done: used, total: limit })}
            </Text>
            <View className="bg-separator h-[5px] w-full overflow-hidden rounded-full">
                <View
                    className={cn("h-full rounded-full", ANDROID ? "bg-m3-primary" : "bg-tint")}
                    style={{ width: `${Math.min(100, (100 * used) / limit)}%` }}
                />
            </View>
        </View>
    );
}

/** How much of one free limit is used. A lapsed Pro keeps what it made, so `used` can be past `limit`. */
export function LimitRow({
    detail,
    label,
    limit,
    onPress,
    used,
}: {
    detail?: string;
    label: string;
    limit: number;
    onPress?: () => void;
    used: number;
}) {
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const meter = <Meter limit={limit} used={used} wide={largeText} />;
    const body = (
        <RowShell below={largeText ? meter : undefined} detail={detail} title={label}>
            {largeText ? null : meter}
            {onPress ? (
                <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            ) : null}
        </RowShell>
    );
    return onPress === undefined ? (
        <View accessible>{body}</View>
    ) : (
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
    return used === null ? null : <LimitRow label={t("pro.compare.payoffs")} limit={FREE_PAYOFF_PLANS} used={used} />;
}

function ComparePlans({ onPress }: { onPress: () => void }) {
    const t = useTranslation();
    const { tint } = useColors();
    const { primary } = useMaterialColors();
    return (
        <Pressable
            accessibilityRole="link"
            className="flex-row items-center gap-1 active:opacity-60"
            hitSlop={12}
            onPress={onPress}
        >
            <Text className={cn("text-caption font-sans-bold", ANDROID ? "text-m3-primary" : "text-tint")}>
                {t("settings.freePlan.cta")}
            </Text>
            <HugeiconsIcon color={ANDROID ? primary : tint} icon={ArrowUpRight01Icon} size={14} strokeWidth={2.4} />
        </Pressable>
    );
}

/** The free plan's limits. `detailed` is the list on the plan page, where the automatic entries have their own card. */
export function FreePlanCard({ detailed = false }: { detailed?: boolean }) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const router = usePageRouter();
    const usage = freeLimitUsage(useAccounts(db));
    const pool = useAutologUsage(db);
    const budgets = useCategoryBudgetCount(db);
    const largeText = useAccessibilityTextSize();
    const compare = () => router.push(paywallHref(detailed ? "usage" : "free_plan"));
    return (
        <SettingsCard
            accessory={largeText ? undefined : <ComparePlans onPress={compare} />}
            // Beside the title, the largest text sizes would break one of the two inside its words.
            footerLink={largeText ? { label: t("settings.freePlan.cta"), onPress: compare } : undefined}
            title={t("settings.freePlan.title")}
        >
            <LimitRow label={t("settings.freePlan.accounts")} limit={FREE_ACCOUNTS} used={usage.accounts} />
            {detailed ? null : (
                <LimitRow
                    detail={
                        pool.reset
                            ? t("settings.usage.resets", { date: formatSentenceDate(pool.reset, language) })
                            : undefined
                    }
                    label={t("settings.freePlan.pool")}
                    limit={FREE_FILLED_PER_MONTH}
                    onPress={() => router.push("/settings/usage")}
                    used={pool.used}
                />
            )}
            <LimitRow label={t("settings.freePlan.currencies")} limit={FREE_CURRENCIES} used={usage.currencies} />
            <LimitRow label={t("settings.freePlan.budgets")} limit={FREE_BUDGETS} used={budgets} />
            {detailed ? (
                <>
                    <LimitRow
                        label={t("pro.row.installmentApps")}
                        limit={FREE_INSTALLMENT_APPS}
                        used={usage.installmentApps}
                    />
                    <PayoffLimit />
                    <LinkRow title={t("pro.compare.profiles")} value={t("pro.col.pro")} />
                </>
            ) : null}
        </SettingsCard>
    );
}
