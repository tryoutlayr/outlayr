import { useAtomValue } from "@effect/atom-react/Hooks";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Cause from "effect/Cause";
import { useSegments } from "expo-router";
import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { useRef, useState, useSyncExternalStore } from "react";
import { useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { AmountsHiddenContext, RowAmount } from "@/components/amount-text";
import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { CategoryIconTile } from "@/components/category-icon-tile";
import { DueTile } from "@/components/due-payment-row";
import { NativeSheetContent } from "@/components/native-sheet-content";
import { Text } from "@/components/text";
import { TILE_RADIUS, TILE_SIZE } from "@/components/transfer-tile";
import { cn } from "@/components/tw";
import { useUpdateWaiting } from "@/components/update-sheet";
import { useSheetInsets } from "@/components/use-sheet-insets";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useOpenAccounts } from "@/data/accounts";
import { useGlobalCurrency, useMeta, useMetaHas } from "@/data/app-meta";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import type { DuePayment } from "@/data/due-payments";
import { useLedgerZone } from "@/data/ledger-zone";
import { useUpcomingTransactions } from "@/data/log-filtered";
import { useOnboardingSettled } from "@/data/onboarding";
import { usePaymentDues } from "@/data/payment-dues";
import { usePurchaseIdentities } from "@/data/purchase-identities";
import type { PurchaseIdentity } from "@/data/purchase-identities";
import { useInitialExpenseCount } from "@/data/transactions";
import { mergeUpcoming } from "@/data/upcoming-merge";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { formatDueDay } from "@/domain/dates";
import { foldFees } from "@/domain/day-sections";
import { entryTitle } from "@/domain/entry-title";
import { mayAskPaymentAlerts } from "@/domain/payment-alerts";
import type { PaymentAlertAsk } from "@/domain/payment-alerts";
import { pendingNotices, policyNoticeDue } from "@/domain/policy-notice";
import { resolveTransactionIdentity } from "@/domain/transaction-identity";
import { upcomingBoundary, WEEK_AHEAD_DAYS } from "@/domain/upcoming";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useProductNewsDue } from "@/hooks/use-product-news-due";
import { useLanguage, useTranslation } from "@/i18n/context";
import { freshEntries } from "@/lib/fresh-entries";
import { useTimers, useWhen } from "@/lib/lifecycle";
import { policyNoticesAtom } from "@/lib/policy-notices";
import { reviewRequestedThisSession } from "@/lib/review-prompt";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { paymentAlertsOpenAtom, paymentAlertsRequestAtom } from "@/state/payment-alerts";
import { useScreenTaken, useScreenTurn } from "@/state/screen-turn";
import { answerPaymentAlertsCommand } from "@/state/surfaces-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { seenToursAtom } from "@/tour/tour-state";

const LIST_MAX_SCREEN_SHARE = 0.4;

type AskBase = Omit<PaymentAlertAsk, "hasPayments" | "paymentInWeek">;

function dueTitle(due: DuePayment, t: ReturnType<typeof useTranslation>): string {
    if (due.kind !== "cuota" || due.index === 0) {
        return due.name;
    }
    return t("installments.reminder.title", { count: due.count, index: due.index, order: due.name });
}

export function PaymentAlertsSheet() {
    const db = useDatabase();
    const segments: readonly string[] = useSegments();
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    const updateDue = useUpdateWaiting();
    const notices = useAtomValue(policyNoticesAtom);
    const privacySeen = useMeta(db, "privacyNoticeSeen");
    const termsSeen = useMeta(db, "termsNoticeSeen");
    const pending = pendingNotices(notices, { privacy: privacySeen, terms: termsSeen });
    const taken = useScreenTaken("payment-alerts");
    const onboardingPending = !useOnboardingSettled(db);
    const requested = useAtomValue(paymentAlertsRequestAtom);
    const reviewPending = useMeta(db, "reviewPending");
    const reminderChosen = useMeta(db, "reminderChosen");
    const reminderAsked = useMeta(db, "reminderAsked");
    const notificationsAnswered = useMetaHas(db, "showNotifications");
    // The daily reminder's OS prompt only follows an entry saved this session.
    const savedThisSession = useSyncExternalStore(freshEntries.subscribe, freshEntries.marked);
    const reminderPending = savedThisSession && reminderChosen && !reminderAsked && !notificationsAnswered;
    const paymentAlertsAnswered = useMetaHas(db, "paymentAlerts");
    const installmentRemindersAnswered = useMetaHas(db, "installmentReminders");
    const neverAnswered = !paymentAlertsAnswered && !installmentRemindersAnswered;
    const productNewsDue = useProductNewsDue();
    const onTabs = segments[0] === "(tabs)";
    const logInFront = segments[1] === "(transactions)";
    const noticeDue = policyNoticeDue({
        covered,
        hasPending: pending.length > 0,
        lockOpen,
        onTabs,
        updateDue,
    });
    const base: AskBase = {
        covered,
        lockOpen,
        logInFront,
        neverAnswered,
        noticeDue,
        onboardingPending,
        onTabs,
        productNewsDue,
        reminderPending,
        requested,
        reviewPending,
        screenTaken: taken,
        updateDue,
    };
    // Payments assumed, so their queries wait for a moment the sheet could open.
    const armed = mayAskPaymentAlerts({ ...base, hasPayments: true, paymentInWeek: true });
    const [opened, setOpened] = useState(false);
    if (armed && !opened) {
        setOpened(true);
    }
    if (!neverAnswered || !opened) {
        return null;
    }
    return <PaymentAlertsProbe base={base} db={db} />;
}

function PaymentAlertsProbe({ base, db }: { base: AskBase; db: Database }) {
    const nowMs = useNow();
    const zone = useLedgerZone(db);
    const due = usePaymentDues(db, nowMs);
    const scheduled = useUpcomingTransactions(db, nowMs, false, true);
    const { pendingId } = useDeferredDelete("row");
    const { pendingId: pendingAccountId } = useDeferredDelete("account");
    const upcoming = scheduled.rows.filter((row) => !goesWithPendingDelete(row, pendingId));
    const accounts = useOpenAccounts(db).filter((account) => account.id !== pendingAccountId);
    const identities = usePurchaseIdentities(db);
    const now = new Date(nowMs);
    const entries = mergeUpcoming(foldFees(upcoming), due, now, { expensesOnly: true, zone });
    const shown = entries.slice(0, 3);
    const today = zonedCalendar(zone).startOfDay(now);
    const weekEnd = upcomingBoundary(now, WEEK_AHEAD_DAYS, zone);
    const inWeek = entries.some(
        (entry) => entry.date.getTime() >= today.getTime() && entry.date.getTime() < weekEnd.getTime()
    );
    // The tour goes first on a first visit, and a slow phone can get here before the Log has drawn its rows.
    const toursSeen = useAtomValue(seenToursAtom);
    const expenses = useInitialExpenseCount(db, nowMs);
    const tourFirst = base.logInFront && (toursSeen === null || (!toursSeen.has("log") && expenses > 0));
    const may = mayAskPaymentAlerts({ ...base, hasPayments: entries.length > 0, paymentInWeek: inWeek });
    const timers = useTimers();
    const [settled, setSettled] = useState(false);
    // UIKit can drop the sheet while a form is still closing, and that close would count as "Not now".
    // Once settled the tour no longer comes first, or an entry synced in would close a sheet already up.
    useWhen(may && (settled || !tourFirst), () => {
        const stop = timers.after(600, () => setSettled(!reviewRequestedThisSession()));
        return () => {
            stop();
            setSettled(false);
        };
    });
    return (
        <PaymentAlertsView
            accounts={accounts}
            db={db}
            entries={shown}
            identities={identities}
            nowMs={nowMs}
            open={may && settled}
        />
    );
}

function PaymentAlertsView({
    accounts,
    db,
    entries,
    identities,
    nowMs,
    open,
}: {
    accounts: ReturnType<typeof useOpenAccounts>;
    db: Database;
    entries: ReturnType<typeof mergeUpcoming>;
    identities: ReadonlyMap<string, PurchaseIdentity>;
    nowMs: number;
    open: boolean;
}) {
    const t = useTranslation();
    const colors = useColors();
    const sheetInsets = useSheetInsets();
    const { height: screenHeight } = useWindowDimensions();
    const currency = useGlobalCurrency(db);
    const zone = useLedgerZone(db);
    const hideAmounts = useMeta(db, "hideAmounts");
    const answer = useAtomAction(
        answerPaymentAlertsCommand,
        { onFailure: (cause) => console.error("Answering the payment alerts failed", Cause.squash(cause)) },
        SILENT
    );
    const [resolved, setResolved] = useState(false);
    const decided = useRef(false);
    const accountsById = new Map(accounts.map((account) => [account.id, account]));

    const finish = (next: boolean) => {
        if (decided.current) {
            return;
        }
        decided.current = true;
        appAtomRegistry.set(paymentAlertsRequestAtom, false);
        setResolved(true);
        answer({ db, next });
    };

    const shown = useScreenTurn("payment-alerts", !resolved && open);
    useWhen(shown, () => {
        appAtomRegistry.set(paymentAlertsOpenAtom, true);
        return () => appAtomRegistry.set(paymentAlertsOpenAtom, false);
    });

    return (
        <BottomSheet
            native
            nativeBackground={colors.background}
            onOpenChange={(next) => {
                if (!next && shown) {
                    finish(false);
                }
            }}
            open={shown}
        >
            <SafeAreaInsetsContext.Provider value={sheetInsets}>
                <AmountsHiddenContext value={hideAmounts}>
                    <NativeSheetContent>
                        <BottomSheet.Body style={{ maxHeight: screenHeight * LIST_MAX_SCREEN_SHARE }}>
                            <View className="pb-4">
                                <Text
                                    accessibilityRole="header"
                                    className="text-foreground font-sans-semibold text-title"
                                >
                                    {t("settings.notifications.paymentAlertsTitle")}
                                </Text>
                            </View>
                            <View className="border-border border-t">
                                {entries.map((entry) => (
                                    <PaymentAlertRow
                                        zone={zone}
                                        account={
                                            entry.kind === "due"
                                                ? (accountsById.get(entry.due.accountId) ?? null)
                                                : null
                                        }
                                        currency={currency}
                                        entry={entry}
                                        identity={
                                            entry.kind === "due" &&
                                            entry.due.kind === "cuota" &&
                                            entry.due.purchase !== null
                                                ? (identities.get(entry.due.purchase.id) ?? null)
                                                : null
                                        }
                                        key={entry.id}
                                        nowMs={nowMs}
                                    />
                                ))}
                            </View>
                        </BottomSheet.Body>
                        <Button
                            className="mt-5 rounded-full"
                            fullWidth
                            onPress={() => finish(true)}
                            size="md"
                            variant="primary"
                        >
                            {t("settings.notifications.paymentAlertsRemind")}
                        </Button>
                        <Button
                            className="mt-2.5 rounded-full"
                            fullWidth
                            onPress={() => finish(false)}
                            size="md"
                            variant="ghost"
                        >
                            {t("settings.notifications.notNow")}
                        </Button>
                    </NativeSheetContent>
                </AmountsHiddenContext>
            </SafeAreaInsetsContext.Provider>
        </BottomSheet>
    );
}

function PaymentAlertRow({
    zone,
    account,
    currency,
    entry,
    identity,
    nowMs,
}: {
    zone: LedgerZone;
    account: ReturnType<typeof useOpenAccounts>[number] | null;
    currency: string;
    entry: ReturnType<typeof mergeUpcoming>[number];
    identity: PurchaseIdentity | null;
    nowMs: number;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const now = new Date(nowMs);
    const title = entry.kind === "due" ? dueTitle(entry.due, t) : entryTitle(entry.transaction, t);
    const transactionIdentity = entry.kind === "transaction" ? resolveTransactionIdentity(entry.transaction) : null;
    const amount = entry.kind === "due" ? entry.due.amount : entry.transaction.amount;
    const code = entry.kind === "due" ? entry.due.currency : (entry.transaction.currency ?? currency);
    const date = formatDueDay(entry.date, now, language, zone);
    const stacked = useAccessibilityTextSize();
    const figure = <RowAmount amount={amount} code={code} income={false} isFuture showCents={showCents} />;

    return (
        <View className={cn("border-border flex-row gap-3 border-b py-3", stacked ? "items-start" : "items-center")}>
            {entry.kind === "due" ? <DueTile account={account} due={entry.due} identity={identity} /> : null}
            {transactionIdentity === null ? null : (
                <CategoryIconTile
                    color={transactionIdentity.color}
                    emoji={transactionIdentity.emoji}
                    future
                    icon={transactionIdentity.icon}
                    imageUri={entry.kind === "transaction" ? entry.transaction.imageUri : null}
                    radius={TILE_RADIUS}
                    size={TILE_SIZE}
                    type="solid"
                />
            )}
            <View className={cn("flex-1 gap-0.5", stacked && "items-start")}>
                <Text className="text-body text-future shrink" numberOfLines={stacked ? 2 : 1}>
                    {title}
                </Text>
                {stacked ? figure : null}
                <Text className="text-footnote text-muted" numberOfLines={1}>
                    {date}
                </Text>
            </View>
            {stacked ? null : figure}
        </View>
    );
}
