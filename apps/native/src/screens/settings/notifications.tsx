import { api } from "@outlayr/backend/convex/_generated/api";
import { useMutation } from "convex/react";
import * as Cause from "effect/Cause";
import { Platform, View } from "react-native";

import { ChoiceRow, ToggleRow } from "@/components/list/list-row";
import { AreaCentered, AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { Fold } from "@/components/settings/fold";
import { NoticeStack, STACK_MOVE } from "@/components/settings/notice-stack";
import type { StackNotice } from "@/components/settings/notice-stack";
import { ReminderTimeRow } from "@/components/settings/reminder-time-row";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { WEEKDAY_OPTIONS } from "@/data/settings-core";
import { productNewsCountryCode } from "@/domain/product-news";
import type { ProductNewsChoice } from "@/domain/product-news";
import {
    clampTimeOfDay,
    formatTimeOfDay,
    REMINDER_CUSTOM,
    REMINDER_EVENING,
    REMINDER_MORNING,
    reminderTime,
} from "@/domain/reminder";
import type { TimeOfDay } from "@/domain/reminder";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useRegionCode } from "@/hooks/use-region-code";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useBudgetAlertsOn } from "@/lib/budget-push";
import { useCloudAccount } from "@/lib/convex";
import { showDeniedAlert } from "@/lib/notification-denied";
import { useNotificationPermission } from "@/lib/notification-permission";
import { notifyFailure } from "@/lib/notify";
import { useProductNews } from "@/lib/product-news";
import { useReviewAlertsOn } from "@/lib/review-push";
import { SILENT } from "@/state/atom-command";
import { setNumberSettingCommand } from "@/state/settings-commands";
import {
    setBudgetAlertsCommand,
    setReminderTimeCommand,
    setRemindersCommand,
    setReviewAlertsCommand,
} from "@/state/settings-flow-commands";
import { setDueRemindersCommand } from "@/state/surfaces-commands";
import { useAtomAction } from "@/state/use-atom-action";

const OPTIONS = [
    {
        label: "settings.notifications.morning",
        value: REMINDER_MORNING,
    },
    {
        label: "settings.notifications.evening",
        value: REMINDER_EVENING,
    },
    { label: "settings.notifications.custom", value: REMINDER_CUSTOM },
] as const satisfies readonly {
    value: number;
    label: TranslationKey;
}[];

function reportReminderFailure(cause: Cause.Cause<unknown>): void {
    console.error("Reminder update failed", Cause.squash(cause));
}

export function Notifications() {
    const db = useDatabase();
    const reviewAlerts = useReviewAlertsOn();
    const budgetAlerts = useBudgetAlertsOn();
    const setReminders = useAtomAction(setRemindersCommand, { onFailure: reportReminderFailure }, SILENT);
    const setNumber = useAtomAction(setNumberSettingCommand, { onFailure: reportReminderFailure }, SILENT);
    const setTime = useAtomAction(setReminderTimeCommand, { onFailure: reportReminderFailure }, SILENT);
    const setDueReminders = useAtomAction(setDueRemindersCommand, { onFailure: reportReminderFailure }, SILENT);
    const setReviewAlerts = useAtomAction(setReviewAlertsCommand, { onFailure: reportReminderFailure }, SILENT);
    const setBudgetAlerts = useAtomAction(setBudgetAlertsCommand, { onFailure: reportReminderFailure }, SILENT);

    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const { state: settings } = useAppSettings();
    const bank = useBankEntry();
    const cloudAccount = useCloudAccount();
    const largeText = useAccessibilityTextSize();
    const permission = useNotificationPermission();
    // What the phone blocks is not on, whatever the setting says. Unread or unreadable, the settings stand.
    const blocked = permission === "denied" || permission === "undetermined";
    const daily = !blocked && settings.get("showNotifications");
    const subscriptions = !blocked && settings.get("subscriptionReminders");
    const installments = !blocked && settings.get("installmentReminders");
    const weekly = !blocked && settings.get("weeklyRecap");
    const budgets = !blocked && budgetAlerts;
    const review = !blocked && reviewAlerts;
    const showReviewAlerts = Platform.OS === "ios" && bank.shown && bank.accounts > 0;
    const showBudgetAlerts = Platform.OS === "ios" && cloudAccount;
    const option = settings.get("notificationOption");
    const custom = clampTimeOfDay(settings.get("notificationHour"), settings.get("notificationMinute"));
    // Every reminder that arms at this time reads it: daily, weekly, subscriptions and installments.
    const usesTime = daily || weekly || subscriptions || installments;
    const time = formatTimeOfDay(reminderTime(option, custom), use24Hour, language);
    const weekStart = WEEKDAY_OPTIONS.find(({ value }) => value === settings.get("firstWeekday"));

    // The real notices name a charge and its amount. These are samples, so they name neither.
    const notices: StackNotice[] = [
        {
            body: t("settings.notifications.sampleDailyBody"),
            id: "daily",
            on: daily,
            time,
            title: t("reminder.secondEntry.title"),
        },
        {
            body: t("settings.notifications.sampleSubscriptionBody"),
            id: "subscriptions",
            on: subscriptions,
            time,
            title: t("settings.notifications.sampleSubscriptionTitle"),
        },
        {
            body: t("settings.notifications.installmentToggle"),
            id: "installments",
            on: installments,
            time,
            title: t("settings.notifications.sampleInstallmentTitle"),
        },
        {
            body: t("settings.notifications.sampleBudgetBody"),
            id: "budgets",
            on: showBudgetAlerts && budgets,
            title: t("settings.notifications.sampleBudgetTitle"),
        },
        {
            body: t("reminder.recap.body"),
            id: "weekly",
            on: weekly,
            time: weekStart && t(weekStart.label),
            title: t("reminder.weekly.ready"),
        },
        {
            body: t("settings.notifications.sampleReviewBody"),
            id: "review",
            on: showReviewAlerts && review,
            title: t("settings.notifications.sampleReviewTitle"),
        },
    ];

    const chooseOption = (next: number) => setNumber({ db, key: "notificationOption", value: next });

    const chooseTime = ({ hour, minute }: TimeOfDay) => setTime({ db, hour, minute });

    // The page opens on its settings and the phone answers a moment later. A new key makes that answer the starting
    // picture instead of a change to animate.
    const answered = permission === null ? "reading" : "read";

    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage
                    {...scroll}
                    area="notifications"
                    header={<NoticeHeader key={answered} notices={notices} />}
                    title={t("nav.settings.notifications")}
                >
                    <SettingsCard title={t("settings.notifications.section")}>
                        <RowAnchor id="notificationsToggle">
                            <ToggleRow
                                detail={t("settings.notifications.footer")}
                                icon="Notification03"
                                onValueChange={(next) => setReminders({ db, next, onDenied: showDeniedAlert })}
                                title={t("settings.notifications.toggle")}
                                value={daily}
                            />
                        </RowAnchor>
                    </SettingsCard>

                    <Fold clip key={answered} open={usesTime} timing={STACK_MOVE}>
                        <SettingsCard title={t("settings.notifications.timeSection")}>
                            {largeText ? (
                                OPTIONS.map((choice) => (
                                    <ChoiceRow
                                        detail={
                                            choice.value === REMINDER_CUSTOM
                                                ? undefined
                                                : t("settings.notifications.atTime", {
                                                      time: formatTimeOfDay(
                                                          reminderTime(choice.value, custom),
                                                          use24Hour,
                                                          language
                                                      ),
                                                  })
                                        }
                                        key={choice.value}
                                        label={t(choice.label)}
                                        onPress={() => chooseOption(choice.value)}
                                        selected={option === choice.value}
                                    />
                                ))
                            ) : (
                                <View className="py-2.5">
                                    <SegmentedControl
                                        onChange={chooseOption}
                                        options={OPTIONS.map(({ label, value }) => ({ label: t(label), value }))}
                                        value={option}
                                    />
                                </View>
                            )}
                            <Fold clip open={option === REMINDER_CUSTOM} timing={STACK_MOVE}>
                                <ReminderTimeRow onChange={chooseTime} value={custom} />
                            </Fold>
                        </SettingsCard>
                    </Fold>

                    <SettingsCard title={t("settings.notifications.moneySection")}>
                        <RowAnchor id="notificationsSubscription">
                            <ToggleRow
                                detail={t("settings.notifications.subscriptionFooter")}
                                icon="Repeat"
                                onValueChange={(next) => {
                                    setDueReminders({ db, key: "subscriptionReminders", next });
                                }}
                                title={t("settings.notifications.subscriptionToggle")}
                                value={subscriptions}
                            />
                        </RowAnchor>
                        <RowAnchor id="notificationsInstallment">
                            <ToggleRow
                                detail={t("settings.notifications.installmentFooter")}
                                icon="CreditCard"
                                onValueChange={(next) => {
                                    setDueReminders({ db, key: "installmentReminders", next });
                                }}
                                title={t("settings.notifications.installmentToggle")}
                                value={installments}
                            />
                        </RowAnchor>
                        {showBudgetAlerts ? (
                            <ToggleRow
                                detail={t("settings.notifications.budgetFooter")}
                                icon="ChartBarIncreasing"
                                onValueChange={(next) => {
                                    setBudgetAlerts({ db, next, onDenied: showDeniedAlert });
                                }}
                                tint="orange"
                                title={t("settings.notifications.budgetToggle")}
                                value={budgets}
                            />
                        ) : null}
                    </SettingsCard>

                    <SettingsCard title={t("settings.notifications.summarySection")}>
                        <RowAnchor id="notificationsWeekly">
                            <ToggleRow
                                detail={t("settings.notifications.weeklyFooter")}
                                icon="Calendar03"
                                onValueChange={(next) => {
                                    setDueReminders({ db, key: "weeklyRecap", next });
                                }}
                                tint="purple"
                                title={t("settings.notifications.weeklyToggle")}
                                value={weekly}
                            />
                        </RowAnchor>
                        {showReviewAlerts ? (
                            <ToggleRow
                                detail={t("settings.notifications.reviewFooter")}
                                icon="Bank"
                                onValueChange={(next) => {
                                    setReviewAlerts({ db, next, onDenied: showDeniedAlert });
                                }}
                                title={t("settings.notifications.reviewToggle")}
                                value={review}
                            />
                        ) : null}
                    </SettingsCard>

                    <EmailNewsSection />
                </AreaPage>
            )}
        </RowFocus>
    );
}

function NoticeHeader({ notices }: { notices: readonly StackNotice[] }) {
    const t = useTranslation();
    const count = notices.filter((notice) => notice.on).length;
    return (
        <>
            <Fold open={count > 0} timing={STACK_MOVE}>
                {/* On its way out the line keeps the last count, not "0". */}
                <AreaCentered caption={t("settings.notifications.active", { count: Math.max(count, 1) })}>
                    <View className="self-stretch">
                        <NoticeStack notices={notices} />
                    </View>
                </AreaCentered>
            </Fold>
            <Fold open={count === 0} timing={STACK_MOVE}>
                <View className="pt-3">
                    <AreaPicture title={t("settings.notifications.activeNone")} />
                </View>
            </Fold>
        </>
    );
}

function EmailNewsSection() {
    const productNews = useProductNews();
    if (productNews.kind !== "ready" || productNews.view.email === null) {
        return null;
    }
    return <EmailNewsToggle choice={productNews.view.choice} email={productNews.view.email} />;
}

function EmailNewsToggle({ choice, email }: { readonly choice: ProductNewsChoice; readonly email: string }) {
    const t = useTranslation();
    const regionCode = useRegionCode();
    const setProductNews = useMutation(api.mail.setProductNews).withOptimisticUpdate((localStore, args) => {
        const current = localStore.getQuery(api.mail.productNews, {});
        if (current === undefined || current === null) {
            return;
        }
        localStore.setQuery(api.mail.productNews, {}, { ...current, choice: args.choice, prompt: null });
    });

    return (
        <SettingsCard title={t("productNews.settings.section")}>
            <RowAnchor id="notificationsProductNews">
                <ToggleRow
                    detail={t("productNews.settings.footer", { email })}
                    icon="Mail01"
                    onValueChange={(next) => {
                        setProductNews({
                            choice: next ? "yes" : "no",
                            countryCode: productNewsCountryCode(regionCode),
                            source: "settings",
                        }).catch(() => {
                            notifyFailure({ title: t("onboarding.currency.saveFailed.title") });
                        });
                    }}
                    tint="green"
                    title={t("productNews.settings.row")}
                    value={choice === "yes"}
                />
            </RowAnchor>
        </SettingsCard>
    );
}
