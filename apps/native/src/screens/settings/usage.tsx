import { Platform, Pressable } from "react-native";

import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { FreePlanCard, LimitRow } from "@/components/settings/free-plan-card";
import { SettingsCard } from "@/components/settings/settings-card";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import type { IconTint } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { useAccounts } from "@/data/accounts";
import { useAutologUsage } from "@/data/autolog-cap";
import { useCategoryBudgetCount } from "@/data/budgets";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { monthlyResetDate } from "@/domain/free-plan";
import { freeLimitUsage, FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { formatWait, projectLimit } from "@/domain/usage-limits";
import type { LimitBucket, UsageLimits } from "@/domain/usage-limits";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useTickingNow, useUsageLimitsResult } from "@/hooks/use-usage-limits";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useCloudAccount } from "@/lib/convex";
import { usePageRouter } from "@/navigation/page-router";

import { AccountOri } from "./account-ori";

const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";

export function Usage() {
    const { accountId } = useAuthSession();
    const { used, reset } = useAutologUsage(useDatabase());
    const locked = useProLocked();
    const { kind } = useRevenueCat();
    const canUseAI = useAiGate() === "signed-in";
    const plan = { used, reset, locked, pro: kind === "pro", canUseAI };
    return accountId === null ? <UsageView signedOut {...plan} /> : <AccountUsage {...plan} />;
}

interface UsagePlan {
    reset?: Date | null;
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
        <SettingsCard title={t("settings.usage.local")}>
            <LinkRow title={t("settings.freePlan.accounts")} value={String(usage.accounts)} />
            <LinkRow title={t("settings.freePlan.currencies")} value={String(usage.currencies)} />
            <LinkRow title={t("settings.freePlan.budgets")} value={String(budgets)} />
            <LinkRow title={t("pro.row.installmentApps")} value={String(usage.installmentApps)} />
        </SettingsCard>
    );
}

export function UsageView({
    limits,
    signedOut = false,
    reset,
    canUseAI = false,
    used,
    locked,
    pro,
}: UsagePlan & { limits?: UsageLimits | Error | null; signedOut?: boolean }) {
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const cap = FREE_FILLED_PER_MONTH;
    const remaining = Math.max(0, cap - used);
    const available = limits && !(limits instanceof Error) ? limits : null;
    const canScan = canUseAI && (signedOut || (available && projectLimit(available.receiptScan, now).left > 0));
    const scan = canScan && (!locked || remaining > 0);
    let headline = t(pro ? "settings.usage.noCap" : "settings.freePlan.pool");
    if (locked) {
        headline =
            remaining === 0
                ? t("settings.usage.empty", { count: cap })
                : t("log.autolog.left", { count: remaining, cap });
    }
    const resetsOn = reset === undefined && signedOut ? monthlyResetDate(now) : reset;
    const resets =
        pro || !resetsOn ? undefined : t("settings.usage.resets", { date: formatSentenceDate(resetsOn, language) });
    return (
        <AreaPage
            area="account"
            header={<AreaPicture art={<AccountOri size="small" />} caption={resets} size="small" title={headline} />}
            title={t("nav.settings.usage")}
        >
            {pro ? null : (
                <SettingsCard>
                    {locked ? (
                        <LimitRow label={t("settings.freePlan.pool")} limit={cap} used={used} />
                    ) : (
                        <LinkRow title={t("settings.usage.thisMonth", { count: used })} />
                    )}
                </SettingsCard>
            )}
            <Text className="text-caption text-foreground px-1 pt-1.5">{t("settings.usage.capturesKinds")}</Text>
            <Pressable
                accessibilityRole="button"
                className="min-h-11 justify-center self-start px-1 active:opacity-60"
                onPress={() => router.push(scan ? "/transactions/scan" : "/transactions/create")}
            >
                <Text className={cn("text-subtitle font-sans-bold", LINK_CLASS)}>
                    {t(scan ? "log.add.scan" : "settings.usage.byHand")}
                </Text>
            </Pressable>
            <Text className="text-footnote text-muted px-1 pb-4">{t("settings.usage.typing")}</Text>
            {signedOut && !canUseAI && (locked || pro) ? (
                <SettingsCard>
                    <LinkRow
                        icon="UserCircle"
                        onPress={() => router.push("/settings/account")}
                        tint="teal"
                        title={t("settings.usage.signIn")}
                    />
                </SettingsCard>
            ) : null}
            {limits instanceof Error || (limits === null && canUseAI) ? (
                <InlineFailure message={t("settings.usage.failed")} />
            ) : null}
            {locked ? <FreePlanCard detailed /> : null}
            {!locked && !pro ? <LocalCounts /> : null}
            {available ? <HourlyRefills limits={available} /> : null}
        </AreaPage>
    );
}

function HourlyRefills({ limits }: { limits: UsageLimits }) {
    const t = useTranslation();
    const now = useTickingNow(true);
    const rows: { bucket: LimitBucket; icon: SettingsIconName; tint: IconTint; title: TranslationKey }[] = [
        { bucket: limits.receiptScan, icon: "Camera01", tint: "teal", title: "settings.usage.receipts" },
        { bucket: limits.voiceEntry, icon: "Mic01", tint: "blue", title: "settings.usage.voice" },
        { bucket: limits.enrichment, icon: "Sparkles", tint: "purple", title: "settings.usage.suggestions" },
    ];
    if (limits.csvImport) {
        rows.push({ bucket: limits.csvImport, icon: "FileImport", tint: "green", title: "settings.usage.imports" });
    }
    return (
        <SettingsCard title={t("settings.usage.thisHour")}>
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
                        tint={row.tint}
                        title={t(row.title)}
                        value={`${left} / ${capacity}`}
                    />
                );
            })}
        </SettingsCard>
    );
}
