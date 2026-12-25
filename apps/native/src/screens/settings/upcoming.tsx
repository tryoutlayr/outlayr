import type { CurrencyBucket } from "@outlayr/money/currency-totals";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useRouter } from "expo-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, {
    FadeIn,
    FadeInDown,
    FadeOut,
    LayoutAnimationConfig,
    LinearTransition,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";

import { DayTotal, HeroNumber } from "@/components/amount-text";
import { DuePaymentRow } from "@/components/due-payment-row";
import { EmptyState, useMark } from "@/components/empty-state";
import { LinkRow, SettingsSection, ToggleRow } from "@/components/list/list-row";
import { MonoLabel } from "@/components/mono-label";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useOpenAccounts } from "@/data/accounts";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import type { DuePayment } from "@/data/due-payments";
import { useLedgerZone } from "@/data/ledger-zone";
import { useUpcomingTransactions } from "@/data/log-filtered";
import { usePaymentDues } from "@/data/payment-dues";
import { usePurchaseIdentities } from "@/data/purchase-identities";
import { useSubscriptionSuggestions } from "@/data/subscription-suggestions";
import type { UpcomingEntry } from "@/data/upcoming-merge";
import { laterEntries, upcomingMonth, valueEntries } from "@/data/upcoming-month";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useNow } from "@/data/use-now";
import { usePaidCharges } from "@/data/use-paid-charges";
import { useValuation } from "@/data/use-valuation";
import { formatSentenceDate, monthLongTitle } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { clampTimeOfDay, formatTimeOfDay, paymentAlertsOn, reminderTime } from "@/domain/reminder";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useTransactionRowActions } from "@/lib/use-transaction-row-actions";
import { UpcomingRow } from "@/screens/log/components/log-upcoming";
import { useEntryAuthors } from "@/screens/log/use-entry-authors";
import { SubscriptionSuggestions } from "@/screens/settings/subscription-suggestions";
import { UpcomingCalendar } from "@/screens/settings/upcoming-calendar";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { setPaymentAlertsCommand } from "@/state/surfaces-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { MARK_CEILING } from "@/theme/empty-state-ink";
import { DISSOLVE_MS, EASE_DISSOLVE, EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

const TIMELINE_W = MARK_CEILING.insetRow;
const TIMELINE_H = 20;
/** The current month and the year ahead, so a yearly charge is always on some page. */
const MONTHS = 13;
const ROW_STAGGER_MS = 28;
const STAGGERED_ROWS = 8;
const LEAVE_MS = 160;

const settle = LinearTransition.duration(280).easing(EASE_OUT);

function TimelineStops() {
    const ink = useMark();
    const colors = useColors();
    const mid = TIMELINE_H / 2;
    const today = TIMELINE_W * 0.5;

    return (
        <Svg height={TIMELINE_H} viewBox={`0 0 ${TIMELINE_W} ${TIMELINE_H}`} width={TIMELINE_W}>
            <Path d={`M1 ${mid} H${today}`} stroke={colors.foreground} strokeLinecap="round" strokeWidth={1.5} />
            <Circle cx={6} cy={mid} fill={ink.fill} r={2} />
            <Circle cx={12} cy={mid} fill={ink.fill} r={2} />
            <Path d={`M${today} ${mid} H${TIMELINE_W - 1}`} stroke={ink.edge} strokeDasharray="3 3" strokeWidth={1.5} />
            <Path
                d={`M${today} ${mid - 5} V${mid + 5}`}
                stroke={colors.foreground}
                strokeLinecap="round"
                strokeWidth={1.5}
            />
        </Svg>
    );
}

function MonthTotal({
    totals,
    currency,
    label,
    showCents,
}: {
    currency: string;
    label: string;
    showCents: boolean;
    totals: readonly CurrencyBucket[];
}) {
    const [main, ...others] = totals;
    return (
        <View className="items-center pt-4 pb-9">
            <HeroNumber
                amount={main?.amount ?? 0}
                code={main?.currencyCode ?? currency}
                showCents={showCents}
                sign=""
                size={48}
            />
            {others.length > 0 ? (
                <View className="pt-1">
                    <DayTotal showCents={showCents} sizeClass="text-body" totals={others} />
                </View>
            ) : null}
            <LayoutAnimationConfig skipEntering>
                <Animated.View
                    className="pt-1"
                    entering={FadeIn.duration(DISSOLVE_MS).easing(EASE_DISSOLVE)}
                    key={label}
                >
                    <MonoLabel>{label}</MonoLabel>
                </Animated.View>
            </LayoutAnimationConfig>
        </View>
    );
}

/** Rows that arrive one after another when the month or the day they belong to changes. */
function EntryRows({
    children,
    leaving,
    listKey,
}: {
    children: readonly ReactNode[];
    leaving: boolean;
    listKey: string;
}) {
    return (
        <LayoutAnimationConfig skipEntering>
            <Animated.View
                key={listKey}
                style={{
                    opacity: leaving ? 0 : 1,
                    transitionDuration: LEAVE_MS,
                    transitionProperty: "opacity",
                }}
            >
                {children.map((row, index) => (
                    <Animated.View
                        entering={FadeInDown.duration(260)
                            .delay(Math.min(index, STAGGERED_ROWS) * ROW_STAGGER_MS)
                            .easing(EASE_OUT)
                            .withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] })}
                        // Rows have no identity across months: the same charge returns on every page.
                        key={`${listKey}:${index}`}
                    >
                        {row}
                    </Animated.View>
                ))}
            </Animated.View>
        </LayoutAnimationConfig>
    );
}

export function Upcoming() {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const setBoolSetting = useAtomAction(setBoolSettingCommand);
    const setPaymentAlerts = useAtomAction(setPaymentAlertsCommand);
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { state: settings } = useAppSettings();
    const { showCents, use24Hour } = useDisplaySettings().state;
    const { displayCurrency: currency, rates } = useValuation(db);
    const showUpcoming = settings.get("showUpcoming");
    const showSoon = settings.get("showUpcomingSoon");
    const nowMs = useNow();
    const scheduled = useUpcomingTransactions(db, nowMs, false);
    const dues = usePaymentDues(db, nowMs, { months: MONTHS });
    const charged = usePaidCharges(db, nowMs);
    const suggestions = useSubscriptionSuggestions(db, nowMs);
    const { pendingId, requestDelete } = useDeferredDelete("row");
    const { pendingId: pendingAccountId } = useDeferredDelete("account");
    const openRowActions = useTransactionRowActions(nowMs, requestDelete);
    // A row waiting on the undo toast is already gone as far as the figures go,
    // or the monthly cost keeps charging for a subscription the user just deleted.
    const upcoming = scheduled.rows.filter((row) => !goesWithPendingDelete(row, pendingId));
    const paid = charged.filter((row) => !goesWithPendingDelete(row, pendingId));
    const accounts = useOpenAccounts(db).filter((account) => account.id !== pendingAccountId);
    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const purchaseIdentities = usePurchaseIdentities(db);
    const { authorOf } = useEntryAuthors(upcoming);
    // The figures change first and the list after, so neither waits on the other's work mid-turn.
    const [figured, setFigured] = useState(0);
    const [shown, setShown] = useState(0);
    const [pickedDay, setDay] = useState<string | null>(null);

    const now = new Date(nowMs);
    const { dayKey } = zonedCalendar(zone);
    const input = { dues, now, transactions: upcoming, zone };
    const pages = Array.from({ length: MONTHS }, (_, offset) => {
        const page = upcomingMonth({ ...input, currency, offset, paid, rates });
        return {
            ...page,
            entries: valueEntries(page.entries, currency, rates, zone),
            paid: valueEntries(page.paid, currency, rates, zone),
        };
    });
    const month = pages[shown];
    const figures = pages[figured];
    const later = shown === 0 ? valueEntries(laterEntries(input), currency, rates, zone) : [];
    const hasEntries = upcoming.length > 0 || dues.length > 0 || paid.length > 0;
    // The calendar leaves with the last entry and comes back on its first page.
    if (!hasEntries && (shown !== 0 || figured !== 0)) {
        setShown(0);
        setFigured(0);
    }
    const isPicked = (entry: UpcomingEntry) => dayKey(entry.date.getTime()) === pickedDay;
    const picked = month?.paid.find(isPicked) ?? month?.entries.find(isPicked);
    // A picked day whose last charge was deleted or moved filters nothing.
    const day = picked === undefined ? null : pickedDay;
    const alertsOn = paymentAlertsOn({
        installmentReminders: settings.get("installmentReminders"),
        paymentAlerts: settings.get("paymentAlerts"),
        subscriptionReminders: settings.get("subscriptionReminders"),
    });
    const subscriptionOnly = settings.get("subscriptionReminders") && !settings.get("installmentReminders");
    const installmentOnly = settings.get("installmentReminders") && !settings.get("subscriptionReminders");
    let detail: string | undefined;
    if (!alertsOn && subscriptionOnly) {
        detail = t("settings.upcoming.alertOnlySubscriptions");
    } else if (!alertsOn && installmentOnly) {
        detail = t("settings.upcoming.alertOnlyInstallments");
    }
    const custom = clampTimeOfDay(settings.get("notificationHour"), settings.get("notificationMinute"));
    const time = reminderTime(settings.get("notificationOption"), custom);

    const openDue = (due: DuePayment) => {
        if (due.kind === "cuota") {
            router.push({ params: { planId: due.planId }, pathname: "/installments/[planId]" });
            return;
        }
        router.push({ params: { accountId: due.accountId }, pathname: "/accounts/[accountId]" });
    };

    const announce = (index: number) => {
        const next = pages[index];
        if (next === undefined) {
            return;
        }
        const name = monthLongTitle(next.month, language, zone);
        const counted = next.totals.filter((total) => total.transactionCount > 0);
        const amount = counted
            .map((total) => formatAmount(total.amount, total.currencyCode, showCents, language))
            .join(", ");
        AccessibilityInfo.announceForAccessibility(
            counted.length > 0
                ? t("settings.upcoming.announce", { amount, month: name })
                : t("settings.upcoming.announceEmpty", { month: name })
        );
    };

    const row = (entry: UpcomingEntry, settled = false) => {
        if (entry.kind === "due") {
            return (
                <DuePaymentRow
                    account={accountsById.get(entry.due.accountId) ?? null}
                    due={entry.due}
                    identity={
                        entry.due.kind === "cuota" && entry.due.purchase !== null
                            ? (purchaseIdentities.get(entry.due.purchase.id) ?? null)
                            : null
                    }
                    nowMs={nowMs}
                    onPress={openDue}
                    zone={zone}
                />
            );
        }
        return (
            <UpcomingRow
                authorOf={authorOf}
                currency={currency}
                date={entry.date}
                menuItems={(transaction) => openRowActions(transaction, true)}
                nowMs={nowMs}
                onPress={(id) => router.push(`/transactions/${id}`)}
                paid={settled}
                rates={rates}
                transaction={entry.transaction}
                zone={zone}
            />
        );
    };

    const monthName = month === undefined ? "" : monthLongTitle(month.month, language, zone);
    const onDay = (entry: UpcomingEntry) => day === null || isPicked(entry);
    const listed =
        month === undefined
            ? []
            : [
                  ...(day === null ? [] : month.paid.filter(onDay).map((entry) => row(entry, true))),
                  ...month.entries.filter(onDay).map((entry) => row(entry)),
              ];

    return (
        <SettingsScreen>
            {hasEntries && month !== undefined && figures !== undefined ? (
                <>
                    <MonthTotal
                        currency={currency}
                        label={t("settings.upcoming.toPay", { month: monthLongTitle(figures.month, language, zone) })}
                        showCents={showCents}
                        totals={figures.totals}
                    />
                    <UpcomingCalendar
                        accountsById={accountsById}
                        currency={currency}
                        day={day}
                        firstWeekday={settings.get("firstWeekday")}
                        identities={purchaseIdentities}
                        months={pages}
                        nowMs={nowMs}
                        onClear={setFigured}
                        onDay={setDay}
                        onMonth={(index) => {
                            setDay(null);
                            setShown(index);
                        }}
                        onTurn={announce}
                        showCents={showCents}
                        zone={zone}
                    />
                    <SettingsSection
                        accessory={
                            day === null ? undefined : (
                                <Pressable
                                    accessibilityRole="button"
                                    className="active:opacity-60"
                                    hitSlop={12}
                                    onPress={() => setDay(null)}
                                >
                                    <Text className="text-tint text-subtitle font-sans-semibold">
                                        {t("settings.upcoming.showMonth", { month: monthName })}
                                    </Text>
                                </Pressable>
                            )
                        }
                        title={
                            picked === undefined
                                ? t("settings.upcoming.list")
                                : formatSentenceDate(picked.date, language, zone)
                        }
                    >
                        {listed.length > 0 ? (
                            <EntryRows leaving={figured !== shown} listKey={`${shown}:${day ?? ""}`}>
                                {listed}
                            </EntryRows>
                        ) : (
                            <Text className="text-muted text-body py-4">
                                {t("settings.upcoming.emptyMonth", { month: monthName })}
                            </Text>
                        )}
                    </SettingsSection>
                    {later.length > 0 && day === null ? (
                        <Animated.View exiting={FadeOut.duration(160)} layout={settle}>
                            <SettingsSection title={t("settings.upcoming.later")}>
                                {later.map((entry) => (
                                    <View key={entry.id}>{row(entry)}</View>
                                ))}
                            </SettingsSection>
                        </Animated.View>
                    ) : null}
                </>
            ) : (
                <View className="pt-4">
                    <EmptyState body={t("settings.upcoming.empty")} mark={<TimelineStops />} tier="insetRow" />
                </View>
            )}

            <Animated.View layout={settle}>
                <SubscriptionSuggestions currency={currency} showCents={showCents} suggestions={suggestions} />

                <SettingsSection title={t("settings.upcoming.reminders")}>
                    <ToggleRow
                        detail={detail}
                        icon="Bell"
                        onValueChange={(next) => {
                            setPaymentAlerts({ db, next });
                        }}
                        title={t("settings.upcoming.alertToggle")}
                        value={alertsOn}
                    />
                    {alertsOn ? (
                        <LinkRow
                            icon="CalendarClock"
                            onPress={() => router.push("/settings/notifications")}
                            title={t("settings.notifications.whenSection")}
                            value={t("settings.upcoming.alertWhen", {
                                time: formatTimeOfDay(time, use24Hour, language),
                            })}
                        />
                    ) : null}
                </SettingsSection>

                <SettingsSection footer={t("settings.upcoming.footer")} title={t("settings.upcoming.section")}>
                    <ToggleRow
                        icon="Sunrise"
                        onValueChange={(next) => {
                            setBoolSetting({ db, key: "showUpcoming", value: next });
                            if (!next) {
                                setBoolSetting({ db, key: "showUpcomingSoon", value: false });
                            }
                        }}
                        title={t("settings.upcoming.displayOnLog")}
                        value={showUpcoming}
                    />
                    <ToggleRow
                        icon="CalendarClock"
                        onValueChange={(next) => {
                            setBoolSetting({ db, key: "showUpcomingSoon", value: next });
                        }}
                        title={t("settings.upcoming.limitToSoon")}
                        value={showSoon}
                    />
                </SettingsSection>
            </Animated.View>
        </SettingsScreen>
    );
}
