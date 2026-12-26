import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import oriWave from "@/assets/images/ori/wave.webp";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow, SettingsSection } from "@/components/list/list-row";
import { FreePlanRows } from "@/components/settings/free-plan-section";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { useAccounts } from "@/data/accounts";
import { useAutologUsage } from "@/data/autolog-cap";
import { useCategoryBudgetCount } from "@/data/budgets";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { monthlyResetDate } from "@/domain/free-plan";
import { freeLimitUsage, FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { captureAllowance, formatWait, projectLimit } from "@/domain/usage-limits";
import type { LimitBucket, UsageLimits } from "@/domain/usage-limits";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useTickingNow, useUsageLimitsResult } from "@/hooks/use-usage-limits";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useCloudAccount } from "@/lib/convex";

export function Usage() {
    const { accountId } = useAuthSession();
    const { used } = useAutologUsage(useDatabase());
    const locked = useProLocked();
    const { kind } = useRevenueCat();
    const canUseAI = useAiGate() === "signed-in";
    const plan = { used, locked, pro: kind === "pro", canUseAI };
    return accountId === null ? <UsageView signedOut {...plan} /> : <AccountUsage {...plan} />;
}

interface UsagePlan {
    canUseAI?: boolean;
    used: number;
    locked: boolean;
    pro: boolean;
}

function AccountUsage(plan: UsagePlan) {
    const connected = useCloudAccount();
    const limits = useUsageLimitsResult();
    return <UsageView limits={connected ? limits : undefined} {...plan} />;
}

function LocalCounts() {
    const db = useDatabase();
    const t = useTranslation();
    const usage = freeLimitUsage(useAccounts(db));
    const budgets = useCategoryBudgetCount(db);
    return (
        <SettingsSection title={t("settings.usage.local")}>
            <LinkRow title={t("settings.freePlan.accounts")} value={String(usage.accounts)} />
            <LinkRow title={t("settings.freePlan.currencies")} value={String(usage.currencies)} />
            <LinkRow title={t("settings.freePlan.budgets")} value={String(budgets)} />
            <LinkRow title={t("pro.row.installmentApps")} value={String(usage.installmentApps)} />
        </SettingsSection>
    );
}

function Meter({
    used,
    capacity,
    label,
    reset,
}: {
    used: number;
    capacity?: number;
    label: string;
    reset: Date | null;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    return (
        <View className="gap-2">
            {capacity === undefined ? null : (
                <View className="bg-border h-1.5 overflow-hidden rounded-full">
                    <View
                        className="bg-tint h-full rounded-full"
                        style={{ width: `${Math.min(100, (100 * used) / capacity)}%` }}
                    />
                </View>
            )}
            <View className="flex-row flex-wrap justify-between gap-x-2">
                <Text className="text-foreground text-subtitle font-sans-semibold tabular-nums">{label}</Text>
                {reset ? (
                    <Text className="text-muted text-subtitle">
                        {t("settings.usage.resets", { date: formatSentenceDate(reset, language) })}
                    </Text>
                ) : null}
            </View>
        </View>
    );
}

export function UsageView({
    limits,
    signedOut = false,
    canUseAI = false,
    used,
    locked,
    pro,
}: UsagePlan & { limits?: UsageLimits | Error | null; signedOut?: boolean }) {
    const router = useRouter();
    const t = useTranslation();
    const now = useNow();
    const cap = FREE_FILLED_PER_MONTH;
    const remaining = Math.max(0, cap - used);
    const available = limits && !(limits instanceof Error) ? limits : null;
    const bucket = available && captureAllowance(available);
    const captures = bucket && projectLimit(bucket, now);
    const canScan =
        canUseAI &&
        (signedOut ||
            (available &&
                (captures === null || captures.left > 0) &&
                projectLimit(available.receiptScan, now).left > 0));
    const scan = canScan && (!locked || remaining > 0);
    let headline = t(pro ? "settings.usage.noCap" : "settings.freePlan.pool");
    if (locked) {
        headline =
            remaining === 0
                ? t("settings.usage.empty", { count: cap })
                : t("log.autolog.left", { count: remaining, cap });
    }
    return (
        <SettingsScreen>
            <View className="gap-2 pt-4">
                <View className="flex-row items-center">
                    <Text
                        accessibilityRole="header"
                        className="text-foreground font-sans-bold flex-1 text-[26px] leading-8 tracking-tight"
                    >
                        {headline}
                    </Text>
                    <Image contentFit="contain" source={oriWave} style={{ width: 86, height: 86 }} />
                </View>
                {pro ? null : (
                    <Meter
                        capacity={locked ? cap : undefined}
                        used={used}
                        label={
                            locked
                                ? t("settings.usage.captures", { used, count: cap })
                                : t("settings.usage.thisMonth", { count: used })
                        }
                        reset={monthlyResetDate(now)}
                    />
                )}
                <Text className="text-muted text-subtitle">{t("settings.usage.capturesKinds")}</Text>
                <Pressable
                    accessibilityRole="button"
                    className="min-h-11 justify-center self-start active:opacity-60"
                    onPress={() => router.push(scan ? "/transactions/scan" : "/transactions/create")}
                >
                    <Text className="text-tint font-sans-semibold text-body">
                        {t(scan ? "log.add.scan" : "settings.usage.byHand")}
                    </Text>
                </Pressable>
                <Text className="text-muted text-subtitle">{t("settings.usage.typing")}</Text>
            </View>
            {signedOut && !canUseAI && (locked || pro) ? (
                <LinkRow title={t("settings.usage.signIn")} onPress={() => router.push("/auth/sign-in")} />
            ) : null}
            {limits instanceof Error || (limits === null && canUseAI) ? (
                <InlineFailure message={t("settings.usage.failed")} />
            ) : null}
            {captures ? (
                <View className="gap-2 pt-6">
                    <Text className="text-title text-foreground font-sans-bold">{t("settings.usage.account")}</Text>
                    <Meter
                        capacity={captures.capacity}
                        used={captures.capacity - captures.left}
                        label={t("settings.usage.used", {
                            used: captures.capacity - captures.left,
                            count: captures.capacity,
                        })}
                        reset={captures.fullAt === null ? null : new Date(captures.fullAt)}
                    />
                    <Text className="text-muted text-subtitle">{t("settings.usage.both")}</Text>
                </View>
            ) : null}
            {locked ? <FreePlanRows detailed /> : null}
            {!locked && !pro ? <LocalCounts /> : null}
            {available ? <HourlyRefills limits={available} /> : null}
        </SettingsScreen>
    );
}

function HourlyRefills({ limits }: { limits: UsageLimits }) {
    const t = useTranslation();
    const now = useTickingNow(true);
    const rows: { bucket: LimitBucket; icon: SettingsIconName; title: TranslationKey }[] = [
        { bucket: limits.receiptScan, icon: "Camera01", title: "settings.usage.receipts" },
        { bucket: limits.voiceEntry, icon: "Mic01", title: "settings.usage.voice" },
        { bucket: limits.enrichment, icon: "Sparkles", title: "settings.usage.suggestions" },
    ];
    if (limits.csvImport) {
        rows.push({ bucket: limits.csvImport, icon: "FileImport", title: "settings.usage.imports" });
    }
    return (
        <SettingsSection title={t("settings.usage.thisHour")}>
            {rows.map((row) => {
                const { left, capacity, fullAt, nextAt } = projectLimit(row.bucket, now);
                const refill = left === 0 ? nextAt : fullAt;
                return (
                    <LinkRow
                        detail={
                            refill === null
                                ? undefined
                                : t(left === 0 ? "settings.usage.next" : "settings.usage.fullIn", {
                                      time: formatWait(refill - now),
                                  })
                        }
                        icon={row.icon}
                        key={row.title}
                        title={t(row.title)}
                        value={`${left} / ${capacity}`}
                    />
                );
            })}
        </SettingsSection>
    );
}
