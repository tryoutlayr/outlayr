import { useAtomValue } from "@effect/atom-react/Hooks";
import { monthlyRecapOfferMonth, recapOfferMark, recapOfferWorthShowing } from "@outlayr/money/monthly-recap-offer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AmountsHiddenContext, HeroNumber } from "@/components/amount-text";
import { CloseToolbar } from "@/components/close-toolbar";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency, useMeta } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { useMonthRecap } from "@/data/use-month-recap";
import { useNow } from "@/data/use-now";
import { monthLongTitle } from "@/domain/dates";
import { formatAmount, maskedAmount } from "@/domain/money";
import { newYearOpen } from "@/domain/new-year-promo";
import { paywallHref } from "@/domain/paywall-trigger";
import { previousMonth, recapMonth } from "@/domain/recap-month";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useOnMount, useOnUnmount } from "@/lib/lifecycle";
import { paywallPlansAtom } from "@/lib/paywall-plans";
import { posthog } from "@/lib/posthog";
import { changeTone } from "@/screens/recap/change-tone";
import { SILENT } from "@/state/atom-command";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const NARROW_FIGURE = 40;

export function RecapOffer({ month: monthKey }: { month: string | undefined }) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const router = useRouter();
    const { language } = useLanguage();
    const { bottom } = useSafeAreaInsets();
    const { showCents } = useDisplaySettings().state;
    const currency = useGlobalCurrency(db);
    const nowMs = useNow();
    const { billingId } = useAuthSession();
    const month = recapMonth(monthKey, new Date(nowMs), zone);
    const recap = useMonthRecap(db, nowMs, month);
    const loaded = useAtomValue(paywallPlansAtom({ accountId: billingId, attempt: 0 }));
    const plans = AsyncResult.isSuccess(loaded) ? loaded.value : null;
    const plansLoading = AsyncResult.isInitial(loaded);
    const plan = plans?.pro.find((candidate) => candidate.period === "annual") ?? null;
    const newYear = newYearOpen(nowMs);
    const savings = newYear ? (plan?.savingsPercent ?? null) : null;
    const hideAmounts = useMeta(db, "hideAmounts");
    const locked = useProLocked();
    const money = (amount: number) =>
        hideAmounts ? maskedAmount(currency) : formatAmount(Math.abs(amount), currency, showCents, language);
    const mark = recap.exact || hideAmounts ? null : `${currency}?`;
    // A deep link can open any month for anyone, so only the offer the opener would show spends the month.
    const due = monthlyRecapOfferMonth({ blocked: false, locked, now: new Date(nowMs), zone, seen: 0 });
    const spends =
        due !== null && recapOfferMark(due, zone) === recapOfferMark(month, zone) && recapOfferWorthShowing(recap);
    const change = recap.spentChange;
    const [top] = recap.topCategories;
    const markSeen = useAtomAction(setNumberSettingCommand, {}, SILENT);
    const tapped = useRef(false);
    const via = useRef<"close" | "not_now">("close");

    useOnMount(() => {
        // The privacy policy lists no ledger detail for these events, so they carry neither counts nor the month.
        posthog?.capture("monthly_recap_viewed");
        if (spends) {
            markSeen({ db, key: "recapOfferSeen", value: recapOfferMark(month, zone) });
        }
    });

    useOnUnmount(() => {
        if (tapped.current) {
            return;
        }
        posthog?.capture("monthly_recap_dismissed", { via: via.current });
    });

    if (recap.entries === 0) {
        return <CloseToolbar placement="left" />;
    }

    const changeLabel = change === null ? "" : `${change > 0 ? "+" : ""}${Math.round(change * 100)}%`;

    const openOffer = () => {
        if (tapped.current) {
            return;
        }
        tapped.current = true;
        posthog?.capture("monthly_recap_offer_tapped", {
            offering_id: plan?.offer.presentedOfferingContext?.offeringIdentifier ?? null,
            period: plan?.period ?? null,
            product_id: plan?.offer.product.identifier ?? null,
        });
        router.replace(paywallHref("monthly_recap"));
    };

    const notNow = () => {
        via.current = "not_now";
        router.back();
    };

    return (
        <AmountsHiddenContext value={hideAmounts}>
            <CloseToolbar placement="left" />
            <View className="bg-background flex-1">
                <ScrollView
                    contentContainerClassName="px-5 pt-6 pb-6"
                    contentInsetAdjustmentBehavior="automatic"
                    showsVerticalScrollIndicator={false}
                >
                    <MonoLabel>
                        {t("insights.recap.eyebrow", { month: monthLongTitle(month, language, zone) })}
                    </MonoLabel>
                    <Text className="font-sans-semibold text-title text-foreground pt-1">
                        {t("pro.recap.headline", { days: recap.daysLogged, entries: recap.entries })}
                    </Text>

                    <View className="pt-4">
                        <MonoLabel>{t("pro.recap.spent")}</MonoLabel>
                        <View className="flex-row items-baseline gap-2 pt-0.5">
                            <HeroNumber
                                amount={recap.spent}
                                brandFace
                                code={currency}
                                showCents={showCents}
                                sign="-"
                                size={NARROW_FIGURE}
                            />
                            {mark === null ? null : (
                                <Text className="text-subtle text-label font-sans-semibold">{mark}</Text>
                            )}
                        </View>
                    </View>

                    {change === null && top === undefined ? null : (
                        <View className="border-border mt-4 flex-row border-t pt-3">
                            {change === null ? null : (
                                <View className="flex-1 gap-0.5">
                                    <MonoLabel>
                                        {t("insights.recap.versus", {
                                            month: monthLongTitle(previousMonth(month, zone), language, zone),
                                        })}
                                    </MonoLabel>
                                    <Text
                                        className={cn("font-sans-semibold text-title tabular-nums", changeTone(change))}
                                    >
                                        {changeLabel}
                                    </Text>
                                </View>
                            )}
                            {top === undefined ? null : (
                                <View className="flex-1 gap-0.5">
                                    <MonoLabel>{t("pro.recap.topCategory")}</MonoLabel>
                                    <Text className="font-sans-semibold text-title text-foreground" numberOfLines={1}>
                                        {top.name}
                                    </Text>
                                    <Text className="text-footnote text-muted tabular-nums" numberOfLines={1}>
                                        {money(top.amount)}
                                    </Text>
                                </View>
                            )}
                        </View>
                    )}

                    <View className="border-border mt-5 gap-1 border-t pt-4">
                        {newYear ? (
                            <View className="gap-0.5 pb-2">
                                <MonoLabel>{t("pro.newYear.badge")}</MonoLabel>
                                <Text className="font-sans-semibold text-title text-foreground">
                                    {t("pro.newYear.title")}
                                </Text>
                            </View>
                        ) : null}
                        {plan === null ? null : (
                            <>
                                <Text
                                    className={cn(
                                        "font-sans-semibold text-foreground",
                                        newYear ? "text-subtitle" : "text-title"
                                    )}
                                >
                                    {t("pro.recap.yearly", { price: plan.priceString })}
                                </Text>
                                {plan.perMonth === null ? null : (
                                    <Text className="text-subtitle text-muted">
                                        {t("pro.plan.perMonth", { price: plan.perMonth })}
                                    </Text>
                                )}
                                {plan.trial === null ? null : (
                                    <Text className="text-subtitle text-muted">
                                        {t("pro.plan.trialThen", { days: plan.trial.days, price: plan.priceString })}
                                    </Text>
                                )}
                            </>
                        )}
                        {plan === null && plansLoading ? (
                            <Text className="text-subtitle text-muted">{t("pro.plan.loading")}</Text>
                        ) : null}
                        <Text className="text-footnote text-muted">
                            {savings === null ? t("pro.recap.pitch") : t("pro.newYear.sub", { percent: savings })}
                        </Text>
                    </View>
                </ScrollView>
                <View className="gap-2.5 px-5 pt-2" style={{ paddingBottom: Math.max(bottom, 16) }}>
                    <Button className="rounded-full" fullWidth onPress={openOffer} size="md" variant="primary">
                        {t("pro.recap.cta")}
                    </Button>
                    <Button className="rounded-full" fullWidth onPress={notNow} size="md" variant="ghost">
                        {t("pro.recap.notNow")}
                    </Button>
                </View>
            </View>
        </AmountsHiddenContext>
    );
}
