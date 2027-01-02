import { useAtomValue } from "@effect/atom-react/Hooks";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { useMeta } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { useFirstEntryAt } from "@/data/transactions";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { startOfLocalDay } from "@/domain/local-day";
import { newYearBannerDue, newYearOpen } from "@/domain/new-year-promo";
import { paywallHref } from "@/domain/paywall-trigger";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useWhen } from "@/lib/lifecycle";
import { paywallPlansAtom } from "@/lib/paywall-plans";
import { posthog } from "@/lib/posthog";
import { SILENT } from "@/state/atom-command";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

// The Log can remount the card many times a day, and each one would count another view.
let reportedDay = 0;

export function useNewYearDue(db: Database): boolean {
    const nowMs = useNow();
    const zone = useLedgerZone(db);
    const { accountId } = useAuthSession();
    const enabled = useProLocked() && newYearOpen(nowMs);
    const firstEntryAt = useFirstEntryAt(db, accountId, enabled);
    const closedAt = useMeta(db, "newYearBannerClosedAt");
    return enabled && newYearBannerDue({ closedAt, firstEntryAt, nowMs, zone });
}

/** The New Year offer for a settled free ledger; `fallback` keeps the slot whenever the offer is not showing. */
export function LogNewYear({ db, fallback }: { db: Database; fallback: ReactNode }) {
    return useNewYearDue(db) ? <NewYearOffer db={db} fallback={fallback} /> : fallback;
}

function NewYearOffer({ db, fallback }: { db: Database; fallback: ReactNode }) {
    const router = useRouter();
    const today = startOfLocalDay(useNow(), useLedgerZone(db));
    const { billingId } = useAuthSession();
    // Its own attempt: a lookup that failed here offline would otherwise be the paywall's first answer.
    const loaded = useAtomValue(paywallPlansAtom({ accountId: billingId, attempt: -1 }));
    const plans = AsyncResult.isSuccess(loaded) ? loaded.value : null;
    // The saving differs by country, so the card waits for the store's own prices instead of quoting one.
    const percent = plans?.pro.find((plan) => plan.period === "annual")?.savingsPercent ?? null;
    const close = useAtomAction(
        setNumberSettingCommand,
        { onFailure: (cause) => console.warn("[outlayr] closing the New Year card failed", Cause.squash(cause)) },
        SILENT
    );
    useWhen(percent !== null, () => {
        if (reportedDay !== today) {
            reportedDay = today;
            posthog?.capture("new_year_banner_viewed");
        }
        return undefined;
    });
    if (percent === null) {
        return fallback;
    }
    return (
        <NewYearCard
            onClose={() => {
                posthog?.capture("new_year_banner_dismissed");
                close({ db, key: "newYearBannerClosedAt", value: Date.now() });
            }}
            onOpen={() => {
                posthog?.capture("new_year_banner_tapped");
                router.push(paywallHref("new_year_2027"));
            }}
            percent={percent}
        />
    );
}

interface NewYearCardProps {
    onClose: () => void;
    onOpen: () => void;
    percent: number;
}

export function NewYearCard({ onClose, onOpen, percent }: NewYearCardProps) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="border-border my-2 border-y">
            <View className="min-h-11 flex-row items-center justify-between gap-3 pt-1">
                <Text className="text-foreground text-subtitle font-sans-semibold shrink">
                    {t("pro.newYear.banner.title")}
                </Text>
                <Pressable
                    accessibilityLabel={t("common.close")}
                    accessibilityRole="button"
                    className="active:opacity-60"
                    hitSlop={12}
                    onPress={onClose}
                    testID="new-year-close"
                >
                    <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={16} strokeWidth={2.2} />
                </Pressable>
            </View>
            <Text className="text-foreground text-subtitle pb-2.5">{t("pro.newYear.banner.body", { percent })}</Text>
            <Pressable
                accessibilityRole="button"
                className="border-border min-h-11 flex-row items-center gap-1 border-t active:opacity-60"
                onPress={onOpen}
                testID="new-year-open"
            >
                <Text className="text-tint text-subtitle font-sans-semibold shrink">{t("pro.newYear.banner.cta")}</Text>
                <HugeiconsIcon color={colors.tint} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            </Pressable>
        </View>
    );
}
