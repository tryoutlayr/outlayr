import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { CATALOGS, EN } from "@/i18n/catalog";
import type { Language } from "@/i18n/languages";
import { runtimeLanguage } from "@/i18n/runtime";
import { translate } from "@/i18n/translate";
import type { TranslationParams } from "@/i18n/translate";
import type { DatedReminder } from "@/lib/reminders";

import { formatTime, monthLongTitle } from "./dates";
import { daysBetween } from "./local-day";
import { formatAmount, roundToMinorUnits } from "./money";
import { recapMonthKey } from "./recap-month";
import { recapWeekKey } from "./recap-week";
import { dayNumber, dayNumberStart, keyDayNumber } from "./streak";
import type { WeekRecap } from "./week-recap";

// Daily nudges and recaps follow the person when they travel, even with a fixed ledger zone.
const { addDays, addMonths, firstOfMonth, startOfDay } = zonedCalendar(DEVICE_ZONE);

export const REMINDER_MORNING = 1;
export const REMINDER_EVENING = 2;
export const REMINDER_CUSTOM = 3;

export interface TimeOfDay {
    hour: number;
    minute: number;
}

const MORNING: TimeOfDay = { hour: 8, minute: 0 };
const EVENING: TimeOfDay = { hour: 20, minute: 0 };

export function clampTimeOfDay(hour: number, minute: number): TimeOfDay {
    if (!(Number.isFinite(hour) && Number.isFinite(minute))) {
        return MORNING;
    }
    return {
        hour: Math.min(23, Math.max(0, Math.floor(hour))),
        minute: Math.min(59, Math.max(0, Math.floor(minute))),
    };
}

export function reminderTime(option: number, custom: TimeOfDay): TimeOfDay {
    switch (option) {
        case REMINDER_EVENING: {
            return EVENING;
        }
        case REMINDER_CUSTOM: {
            return custom;
        }
        default: {
            return MORNING;
        }
    }
}

// Hand-rolled, not `toLocaleTimeString`: Hermes ships without ICU and every locale would read back as en-US.
export function formatTimeOfDay(
    { hour, minute }: TimeOfDay,
    use24Hour = false,
    language: Language = runtimeLanguage()
): string {
    const at = new Date();
    at.setHours(hour, minute, 0, 0);
    return formatTime(at, use24Hour, language);
}

export type ReminderPermission = "granted" | "denied" | "undetermined" | "unknown";

export type EnableReminderStep = "schedule" | "request" | "open-settings";

export function enableReminderStep(permission: ReminderPermission): EnableReminderStep {
    switch (permission) {
        case "granted": {
            return "schedule";
        }
        case "denied":
        case "unknown": {
            return "open-settings";
        }
        default: {
            return "request";
        }
    }
}

export const SHORT_REMINDER_ID = "outlayr.short";

export type ReminderReconcile = "schedule" | "disable" | "none";

// iOS permission can change behind the app's back, so anything short of `granted` writes the setting back off.
// Granted re-arms: a restore carries the setting across but not the pending request.
export function reminderReconcile(enabled: boolean, permission: ReminderPermission): ReminderReconcile {
    if (!enabled) {
        return "none";
    }
    if (permission === "unknown") {
        return "none";
    }
    return permission === "granted" ? "schedule" : "disable";
}

/** The one switch reads on only while every pass it turned on is still on. */
export function paymentAlertsOn(alerts: {
    installmentReminders: boolean;
    paymentAlerts: boolean;
    subscriptionReminders: boolean;
}): boolean {
    return alerts.paymentAlerts && alerts.installmentReminders && alerts.subscriptionReminders;
}

const SECOND_ENTRY_WINDOW_DAYS = 2;

export interface SecondEntryNudgeInput {
    armedAt: number;
    entries: number;
    now: Date;
    savedAt: number;
}

export function secondEntryNudge({ armedAt, entries, now, savedAt }: SecondEntryNudgeInput): Date | null {
    const saved = new Date(savedAt);
    const expired = now.getTime() >= addDays(startOfDay(saved), SECOND_ENTRY_WINDOW_DAYS).getTime();
    const delivered = armedAt > 0 && now.getTime() >= armedAt;
    return entries > 1 || expired || delivered ? null : saved;
}

export const DAILY_REMINDER_PREFIX = "outlayr.daily-reminder";

const DAILY_REMINDER_DAYS = 7;
const MAX_QUIET_DAYS = 6;
const MORNING_ENDS_HOUR = 12;

export interface LastEntry {
    amount: number;
    category: string | null;
    currency: string;
    date: Date;
    income: boolean;
    note: string;
}

export interface DailyReminderInput {
    hideAmounts: boolean;
    language?: Language;
    last: LastEntry | null;
    /** The ledger's zone, which the days in `nothingSpent` are named in. */
    ledgerZone?: LedgerZone;
    /** Days confirmed as "Nothing spent", as `YYYY-MM-DD`. */
    nothingSpent?: readonly string[];
    now: Date;
    secondEntryAfter?: Date | null;
    time: TimeOfDay;
}

export function dailyReminderNotices({
    hideAmounts,
    language = runtimeLanguage(),
    last,
    ledgerZone = DEVICE_ZONE,
    nothingSpent = [],
    now,
    secondEntryAfter = null,
    time,
}: DailyReminderInput): DatedReminder[] {
    const confirmed = new Set(nothingSpent.map(keyDayNumber));
    const say = (key: string, params?: TranslationParams) =>
        translate(key, { catalog: CATALOGS[language], fallback: EN, params });
    const weekday = (day: Date) => say(`dates.weekdayLong.${day.getDay()}`);
    const morning = time.hour < MORNING_ENDS_HOUR;
    const lastDay = last === null ? null : startOfDay(last.date);
    const lastLedgerDay = last === null ? 0 : dayNumber(last.date.getTime(), ledgerZone);
    const secondEntryDay = secondEntryAfter === null ? null : startOfDay(secondEntryAfter);
    const entry =
        last === null
            ? ""
            : [
                  last.note.trim() || last.category?.trim() || say(last.income ? "common.income" : "common.expense"),
                  hideAmounts
                      ? ""
                      : `${last.income ? "+" : ""}${formatAmount(last.amount, last.currency, true, language)}`,
              ]
                  .filter(Boolean)
                  .join(" ");

    return Array.from({ length: DAILY_REMINDER_DAYS }, (_, offset) => addDays(startOfDay(now), offset)).flatMap(
        (fireDay): DatedReminder[] => {
            const fireAt = new Date(fireDay);
            fireAt.setHours(time.hour, time.minute, 0, 0);
            const subject = morning ? addDays(fireDay, -1) : fireDay;
            const quiet = lastDay === null ? 0 : daysBetween(lastDay.getTime(), fireDay.getTime());
            // What the Log will call today or yesterday when this is read, which on a trip is not the phone's day.
            const subjectDay = dayNumber(fireAt.getTime(), ledgerZone) - (morning ? 1 : 0);
            if (
                fireAt.getTime() <= now.getTime() ||
                confirmed.has(subjectDay) ||
                (lastDay !== null && (lastDay.getTime() >= subject.getTime() || quiet > MAX_QUIET_DAYS))
            ) {
                return [];
            }
            const id = `${DAILY_REMINDER_PREFIX}.${fireDay.getTime()}`;
            if (lastDay === null) {
                return [
                    morning
                        ? {
                              body: say("reminder.daily.first"),
                              data: { kind: "daily", open: "create" },
                              fireAt,
                              id,
                              title: say("reminder.daily.empty"),
                          }
                        : {
                              body: say("reminder.firstExpense.body"),
                              data: { kind: "first_expense", open: "create" },
                              fireAt,
                              id,
                              title: say("reminder.firstExpense.title"),
                          },
                ];
            }
            if (
                secondEntryDay !== null &&
                daysBetween(secondEntryDay.getTime(), lastDay.getTime()) === 0 &&
                daysBetween(secondEntryDay.getTime(), fireDay.getTime()) === 1
            ) {
                return [
                    {
                        body: say("reminder.secondEntry.body", { entry }),
                        data: { kind: "second_entry", open: "create" },
                        fireAt,
                        id,
                        title: say("reminder.secondEntry.title"),
                    },
                ];
            }
            const data: Record<string, string> = morning
                ? { date: String(addDays(fireAt, -1).getTime()), kind: "daily", open: "create" }
                : { kind: "daily", open: "create" };
            // Since the last day that is accounted for: an entry, or a day confirmed as nothing spent.
            let accounted = subjectDay - 1;
            while (accounted > lastLedgerDay && !confirmed.has(accounted)) {
                accounted -= 1;
            }
            if (accounted < subjectDay - 1) {
                return [
                    {
                        body: say("reminder.daily.catchUp", { entry }),
                        data,
                        fireAt,
                        id,
                        title: say("reminder.daily.since", { day: weekday(dayNumberStart(accounted, DEVICE_ZONE)) }),
                    },
                ];
            }
            return [
                {
                    body:
                        quiet === 1
                            ? say("reminder.daily.lastYesterday", { entry })
                            : say("reminder.daily.lastOn", { day: weekday(lastDay), entry }),
                    data,
                    fireAt,
                    id,
                    title: say(morning ? "reminder.daily.yesterday" : "reminder.daily.today"),
                },
            ];
        }
    );
}

export const RECAP_REMINDER_PREFIX = "outlayr.monthly-recap";

export function monthlyRecapNotice(
    month: Date,
    time: TimeOfDay,
    language: Language = runtimeLanguage()
): DatedReminder {
    const fireAt = addMonths(firstOfMonth(month), 1);
    fireAt.setHours(time.hour, time.minute, 0, 0);
    const key = recapMonthKey(month, DEVICE_ZONE);
    const say = (id: string, params?: TranslationParams) =>
        translate(id, { catalog: CATALOGS[language], fallback: EN, params });
    return {
        body: say("reminder.recap.body"),
        data: { month: key, open: "recap" },
        fireAt,
        id: `${RECAP_REMINDER_PREFIX}.${key}`,
        title: say("reminder.recap.title", { month: monthLongTitle(month, language, DEVICE_ZONE) }),
    };
}

export const WEEKLY_RECAP_REMINDER_PREFIX = "outlayr.weekly-recap";

interface WeeklyRecapCopyInput {
    amount: (value: number) => string;
    change: number;
    hideAmounts: boolean;
    recap: WeekRecap;
    say: (id: string, params?: TranslationParams) => string;
}

function weeklyRecapTitle({ amount, hideAmounts, recap, say }: WeeklyRecapCopyInput): string {
    if (recap.quiet) {
        return say("reminder.weekly.quietTitle");
    }
    if (hideAmounts || !recap.exact) {
        return say("reminder.weekly.ready");
    }
    return say("reminder.weekly.title", { amount: amount(recap.spent) });
}

function weeklyRecapBody({ amount, change, hideAmounts, recap, say }: WeeklyRecapCopyInput): string {
    if (recap.quiet) {
        return hideAmounts || recap.priorSpent <= 0
            ? say("reminder.weekly.quietHidden")
            : say("reminder.weekly.quietBody", { amount: amount(recap.priorSpent) });
    }
    const { topCategory } = recap;
    // The largest category and the change against last week are only known when every amount is.
    if (topCategory === null || !recap.exact) {
        return say("reminder.recap.body");
    }
    const named = hideAmounts
        ? { category: topCategory.name }
        : { category: topCategory.name, top: amount(topCategory.amount) };
    if (recap.priorSpent <= 0 || change === 0) {
        return say(hideAmounts ? "reminder.weekly.hiddenFirst" : "reminder.weekly.first", named);
    }
    const more = change > 0;
    if (hideAmounts) {
        return say(more ? "reminder.weekly.hiddenMore" : "reminder.weekly.hiddenLess", named);
    }
    const delta = amount(Math.abs(change));
    return say(more ? "reminder.weekly.more" : "reminder.weekly.less", { ...named, delta });
}

export interface WeeklyRecapNoticeInput {
    currency: string;
    hideAmounts: boolean;
    language?: Language;
    recap: WeekRecap;
    time: TimeOfDay;
    week: Date;
}

export function weeklyRecapNotice({
    currency,
    hideAmounts,
    language = runtimeLanguage(),
    recap,
    time,
    week,
}: WeeklyRecapNoticeInput): DatedReminder | null {
    if (recap.quiet && recap.priorEntries === 0 && recap.priorSpent === 0) {
        return null;
    }
    const fireAt = addDays(week, 7);
    fireAt.setHours(time.hour, time.minute, 0, 0);
    const key = recapWeekKey(week, DEVICE_ZONE);
    const say = (id: string, params?: TranslationParams) =>
        translate(id, { catalog: CATALOGS[language], fallback: EN, params });
    const amount = (value: number) => formatAmount(value, currency, true, language);
    // Rounded first: summed floats differ by dust, which would read as "$0.00 more".
    const change = roundToMinorUnits(recap.spent - recap.priorSpent, currency);
    const copy = { amount, change, hideAmounts, recap, say };

    return {
        body: weeklyRecapBody(copy),
        data: { kind: "weekly_recap", open: "week_recap", week: key },
        fireAt,
        id: `${WEEKLY_RECAP_REMINDER_PREFIX}.${key}`,
        title: weeklyRecapTitle(copy),
    };
}
