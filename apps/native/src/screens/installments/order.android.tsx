import type { InstallmentStanding } from "@outlayr/money/installments";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Stack } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HeroNumber } from "@/components/amount-text";
import { Eyebrow } from "@/components/category-list-chrome";
import { FilledButton } from "@/components/filled-button";
import { ListItemFrame, ListItemText } from "@/components/list/material-list-item";
import { MonoLabel } from "@/components/mono-label";
import { ScreenHeader } from "@/components/screen-header";
import { Text } from "@/components/text";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import type { InstallmentRow, PlanWithStanding } from "@/data/installments-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { formatSentenceDate } from "@/domain/dates";
import { orderPlanPhrase } from "@/domain/installment-plan-phrase";
import { formatAmount } from "@/domain/money";
import { orderName } from "@/domain/order-name";
import { useLanguage, useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { CuotaSheet } from "./cuota-sheet";
import { FeeSuggestion } from "./fee-suggestion";
import { installmentTitle, lateFeeSuggestion, scheduleRowWording } from "./labels";
import { useInstallmentEntry, useOrderActions } from "./use-order";

const PRESSED_ALPHA = 0.12;
const STATUS_TONE = {
    overdue: "text-m3-error",
    paid: "text-income",
    partial: "text-m3-on-surface-variant",
} as const;

export function InstallmentOrder({ planId }: { planId: string }) {
    const { entry, leave, nowMs } = useInstallmentEntry(planId);
    return entry == null ? null : <OrderLoaded entry={entry} leave={leave} nowMs={nowMs} />;
}

function OrderLoaded({ entry, leave, nowMs }: { entry: PlanWithStanding; leave: () => void; nowMs: number }) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const m3 = useMaterialColors();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const { plan, purchase, standing } = entry;
    const account = useAccounts(db).find((row) => row.id === plan.accountId);
    const money = (value: number) => formatAmount(value, plan.currency, showCents, language);
    const planLine = orderPlanPhrase(t, standing.rows, zone);
    const {
        canDeleteEverything,
        cuotaSheetRef,
        deleteEverything,
        deletePending,
        edit,
        editing,
        editPurchase,
        pay,
        setEditing,
    } = useOrderActions(entry, leave);
    const feeSuggestion = lateFeeSuggestion(standing);

    return (
        <View className="bg-m3-surface flex-1">
            <ScreenHeader title={orderName(t, purchase)} />
            <Stack.Screen.BackButton displayMode="minimal" />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Menu accessibilityLabel={t("installments.order")}>
                    <Stack.Toolbar.Icon {...toolbarIcon("more")} />
                    {purchase ? (
                        <Stack.Toolbar.MenuAction onPress={editPurchase}>
                            {t("installments.edit")}
                        </Stack.Toolbar.MenuAction>
                    ) : null}
                    {standing.finished ? null : (
                        <Stack.Toolbar.MenuAction destructive onPress={deletePending}>
                            {t("installments.deletePending")}
                        </Stack.Toolbar.MenuAction>
                    )}
                    {canDeleteEverything ? (
                        <Stack.Toolbar.MenuAction destructive onPress={deleteEverything}>
                            {t("installments.deleteEverything")}
                        </Stack.Toolbar.MenuAction>
                    ) : null}
                </Stack.Toolbar.Menu>
            </Stack.Toolbar>
            <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24, paddingHorizontal: 16 }}>
                <View className="items-center gap-1 pt-6 pb-4">
                    <MonoLabel>{t("installments.leftToPay")}</MonoLabel>
                    <HeroNumber amount={standing.remaining} code={plan.currency} showCents={showCents} sign="" />
                    {planLine ? <Text className="text-body text-m3-on-surface text-center">{planLine}</Text> : null}
                    {purchase ? (
                        <Text className="text-caption text-m3-on-surface-variant text-center">
                            {[
                                account?.name,
                                t("installments.bought", {
                                    date: formatSentenceDate(purchase.date, language, zone),
                                    price: money(purchase.amount),
                                }),
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                        </Text>
                    ) : null}
                    {standing.next ? (
                        // Side by side while both amounts fit, else one under the other.
                        <View className="w-full flex-row flex-wrap gap-3 pt-5">
                            <View className="min-w-[46%] grow">
                                <FilledButton
                                    label={t("installments.pay", { amount: money(standing.next.remaining) })}
                                    onPress={() => pay(false)}
                                />
                            </View>
                            <View className="min-w-[46%] grow">
                                <Pressable
                                    accessibilityRole="button"
                                    android_ripple={{ color: withAlpha(m3.onSecondaryContainer, PRESSED_ALPHA) }}
                                    className="bg-m3-secondary-container min-h-14 justify-center overflow-hidden rounded-[28px] px-6 py-3"
                                    onPress={() => pay(true)}
                                >
                                    <Text className="font-sans-medium text-body text-m3-on-secondary-container text-center">
                                        {t("installments.payAll", { amount: money(standing.remaining) })}
                                    </Text>
                                </Pressable>
                            </View>
                        </View>
                    ) : null}
                    {feeSuggestion ? (
                        <FeeSuggestion
                            accountId={plan.accountId}
                            currency={plan.currency}
                            key={feeSuggestion.row.id}
                            row={feeSuggestion.row}
                            visible={feeSuggestion.visible}
                        />
                    ) : null}
                </View>

                <View className="pt-2 pb-2">
                    <Eyebrow colors={colors}>{t("installments.schedule")}</Eyebrow>
                </View>
                {standing.rows.map((row) => (
                    <ScheduleRow
                        zone={zone}
                        count={standing.installmentsTotal}
                        isNext={row === standing.next}
                        key={row.row.id}
                        money={money}
                        nowMs={nowMs}
                        onPress={row.row.sequence === 0 ? undefined : () => edit({ ...row.row })}
                        row={row}
                    />
                ))}
            </ScrollView>
            <CuotaSheet
                accountId={plan.accountId}
                count={standing.installmentsTotal}
                currency={plan.currency}
                earliest={purchase?.date}
                onDismiss={() => setEditing(null)}
                ref={cuotaSheetRef}
                row={editing}
            />
        </View>
    );
}

interface ScheduleRowProps {
    zone: LedgerZone;
    count: number;
    isNext: boolean;
    money: (value: number) => string;
    nowMs: number;
    onPress?: () => void;
    row: InstallmentStanding<InstallmentRow>;
}

function ScheduleRow({ count, isNext, money, nowMs, onPress, row, zone }: ScheduleRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { breakdown, status, when } = scheduleRowWording(t, language, row, { isNext, money, nowMs }, zone);
    const title = installmentTitle(t, row.row, count);
    const amount = money(row.owed);
    return (
        <ListItemFrame
            accessibilityLabel={[title, when, amount, breakdown, status?.text].filter(Boolean).join(", ")}
            accessibilityRole={onPress ? "button" : undefined}
            onPress={onPress}
            twoLine
        >
            <View className="flex-1">
                <ListItemText attention={row.overdue} supporting={[when]} title={title} />
            </View>
            <View className="items-end">
                <Text className="font-sans-medium text-body text-m3-on-surface leading-6 tabular-nums">{amount}</Text>
                {breakdown ? (
                    <Text className="text-caption text-m3-on-surface-variant leading-5 tabular-nums">{breakdown}</Text>
                ) : null}
                {status ? (
                    <Text className={`text-caption leading-5 ${STATUS_TONE[status.tone]}`}>{status.text}</Text>
                ) : null}
            </View>
        </ListItemFrame>
    );
}
