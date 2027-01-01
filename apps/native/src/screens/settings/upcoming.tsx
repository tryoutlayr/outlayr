import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { use, useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Pressable } from "react-native";
import Animated, { FadeIn, FadeInDown, LayoutAnimationConfig, LinearTransition } from "react-native-reanimated";

import receipt from "@/assets/images/receipt-tile.webp";
import { AmountsHiddenContext } from "@/components/amount-text";
import { CardRow } from "@/components/list/card-row";
import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { dueHref } from "@/components/ori/ori-today";
import { AreaAmount } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useAppSettings, useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useOpenAccounts } from "@/data/accounts";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { useUpcomingTransactions } from "@/data/log-filtered";
import { usePaymentDues } from "@/data/payment-dues";
import { usePurchaseIdentities } from "@/data/purchase-identities";
import { useSubscriptionSuggestions } from "@/data/subscription-suggestions";
import type { UpcomingEntry } from "@/data/upcoming-merge";
import { isToPay, laterEntries, leadingTotal, upcomingMonth, valueEntries } from "@/data/upcoming-month";
import type { UpcomingMonth } from "@/data/upcoming-month";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useNow } from "@/data/use-now";
import { usePaidCharges } from "@/data/use-paid-charges";
import { useValuation } from "@/data/use-valuation";
import { formatSentenceDate, monthLongTitle } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { clampTimeOfDay, formatTimeOfDay, paymentAlertsOn, reminderTime } from "@/domain/reminder";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useTransactionRowActions } from "@/lib/use-transaction-row-actions";
import { useEntryAuthors } from "@/screens/log/use-entry-authors";
import { PaymentRow } from "@/screens/settings/payment-row";
import { SubscriptionSuggestions } from "@/screens/settings/subscription-suggestions";
import { UpcomingCalendar } from "@/screens/settings/upcoming-calendar";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { setPaymentAlertsCommand } from "@/state/surfaces-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { DISSOLVE_MS, EASE_DISSOLVE, EASE_OUT } from "@/theme/motion";

/** The current month and the year ahead, so a yearly charge is always on some page. */
const MONTHS = 13;
const ROW_STAGGER_MS = 28;
const STAGGERED_ROWS = 8;
const LEAVE_MS = 160;

// The pace of a card's own edge, which these move with.
const settle = LinearTransition.duration(220).easing(EASE_OUT);

const ART = 62;
const art = (
    <Image
        accessible={false}
        contentFit="cover"
        source={receipt}
        style={{
            borderCurve: "continuous",
            borderRadius: 14,
            height: ART,
            transform: [{ rotate: "6deg" }],
            width: ART,
        }}
    />
);

/** The month's total. What no rate converts stays in its own currency, ahead of the words. */
function MonthTotal({ currency, empty, month }: { currency: string; empty: boolean; month: UpcomingMonth }) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const { lead, others } = leadingTotal(month.totals, currency);
    const rest = hidden
        ? []
        : others.map(
              ({ amount, currencyCode }) => `+ ${formatAmount(Math.abs(amount), currencyCode, showCents, language)}`
          );
    const label = t("settings.upcoming.toPay", { month: monthLongTitle(month.month, language, zone) });
    return (
        <AreaAmount
            amount={Math.abs(lead.amount)}
            art={empty ? undefined : art}
            caption={[...rest, label].join(" ")}
            code={lead.currencyCode}
            showCents={showCents}
        />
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

/** What the page says in place of a list with nothing in it. */
function EmptyLine({ children }: { children: string }) {
    return (
        <Animated.View entering={FadeIn.duration(DISSOLVE_MS).easing(EASE_DISSOLVE)}>
            <Text className="text-caption text-foreground px-1 pt-1.5 pb-3">{children}</Text>
        </Animated.View>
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
    const hidden = useSetting("hideAmounts");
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

    const open = (entry: UpcomingEntry) => {
        router.push(entry.kind === "due" ? dueHref(entry.due) : `/transactions/${entry.transaction.id}`);
    };

    const announce = (index: number) => {
        const next = pages[index];
        if (next === undefined) {
            return;
        }
        const name = monthLongTitle(next.month, language, zone);
        const { lead, others } = leadingTotal(next.totals, currency);
        const amount = [lead, ...others]
            .map((total) =>
                hidden
                    ? t("log.amounts.hidden")
                    : formatAmount(Math.abs(total.amount), total.currencyCode, showCents, language)
            )
            .join(", ");
        AccessibilityInfo.announceForAccessibility(
            lead.transactionCount > 0
                ? t("settings.upcoming.announce", { amount, month: name })
                : t("settings.upcoming.announceEmpty", { month: name })
        );
    };

    const row = (entry: UpcomingEntry, { dated = false, settled = false } = {}) => (
        <PaymentRow
            author={
                entry.kind === "transaction" ? authorOf(entry.transaction.createdBy, entry.transaction.unsent) : null
            }
            currency={currency}
            dated={dated}
            entry={entry}
            menuItems={(transaction) => openRowActions(transaction, true)}
            onPress={open}
            paid={settled}
            sources={{ accountsById, identities: purchaseIdentities }}
            zone={zone}
        />
    );

    const monthName = month === undefined ? "" : monthLongTitle(month.month, language, zone);
    const toPay = month?.entries.filter(isToPay) ?? [];
    const moves = month?.entries.filter((entry) => !isToPay(entry)) ?? [];
    const ofDay = [
        ...(month?.paid.filter(isPicked).map((entry) => row(entry, { settled: true })) ?? []),
        ...(month?.entries.filter(isPicked).map((entry) => row(entry)) ?? []),
    ];
    const leaving = figured !== shown;

    return (
        <AmountsHiddenContext value={hidden}>
            <AreaPage
                area="ledger"
                header={
                    figures === undefined ? undefined : (
                        <MonthTotal currency={currency} empty={!hasEntries} month={figures} />
                    )
                }
                title={t("settings.row.upcoming")}
            >
                {hasEntries && month !== undefined ? (
                    <>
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
                        {picked === undefined ? (
                            <>
                                {toPay.length > 0 ? (
                                    <SettingsCard title={t("settings.upcoming.due")}>
                                        <EntryRows leaving={leaving} listKey={`${shown}:`}>
                                            {toPay.map((entry) => row(entry))}
                                        </EntryRows>
                                    </SettingsCard>
                                ) : (
                                    <EmptyLine>{t("settings.upcoming.emptyMonth", { month: monthName })}</EmptyLine>
                                )}
                                {moves.length > 0 ? (
                                    <SettingsCard title={t("settings.upcoming.moves")}>
                                        <EntryRows leaving={leaving} listKey={`${shown}:moves`}>
                                            {moves.map((entry) => row(entry))}
                                        </EntryRows>
                                    </SettingsCard>
                                ) : null}
                            </>
                        ) : (
                            <SettingsCard
                                accessory={
                                    <Pressable
                                        accessibilityRole="button"
                                        className="shrink active:opacity-60"
                                        hitSlop={12}
                                        onPress={() => setDay(null)}
                                    >
                                        <Text className="text-tint text-caption font-sans-semibold text-right">
                                            {t("settings.upcoming.showMonth", { month: monthName })}
                                        </Text>
                                    </Pressable>
                                }
                                title={formatSentenceDate(picked.date, language, zone)}
                            >
                                <EntryRows leaving={leaving} listKey={`${shown}:${day}`}>
                                    {ofDay}
                                </EntryRows>
                            </SettingsCard>
                        )}
                        {later.length > 0 && day === null ? (
                            <Animated.View layout={settle}>
                                <SettingsCard leaves title={t("settings.upcoming.later")}>
                                    {later.map((entry) => (
                                        <CardRow key={entry.id}>{row(entry, { dated: true })}</CardRow>
                                    ))}
                                </SettingsCard>
                            </Animated.View>
                        ) : null}
                    </>
                ) : (
                    <EmptyLine>{t("settings.upcoming.empty")}</EmptyLine>
                )}

                <Animated.View layout={settle}>
                    <SubscriptionSuggestions currency={currency} showCents={showCents} suggestions={suggestions} />

                    <SettingsCard title={t("settings.upcoming.reminders")}>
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
                            <CardRow>
                                <LinkRow
                                    icon="Clock01"
                                    onPress={() => router.push("/settings/notifications")}
                                    title={t("settings.notifications.whenSection")}
                                    value={t("settings.upcoming.alertWhen", {
                                        time: formatTimeOfDay(time, use24Hour, language),
                                    })}
                                />
                            </CardRow>
                        ) : null}
                    </SettingsCard>

                    <SettingsCard footer={t("settings.upcoming.footer")} title={t("settings.upcoming.section")}>
                        <ToggleRow
                            icon="View"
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
                            icon="Calendar03"
                            onValueChange={(next) => {
                                setBoolSetting({ db, key: "showUpcomingSoon", value: next });
                            }}
                            title={t("settings.upcoming.limitToSoon")}
                            value={showSoon}
                        />
                    </SettingsCard>
                </Animated.View>
            </AreaPage>
        </AmountsHiddenContext>
    );
}
