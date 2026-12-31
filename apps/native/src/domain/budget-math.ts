import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { TranslationKey } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { runtimeLanguage } from "@/i18n/runtime";

import { dayOfMonth, monthAbbrev } from "./dates";
import { daysBetween, startOfLocalDay } from "./local-day";

function dayMonth(date: Date, language: Language, zone: LedgerZone): string {
    return `${dayOfMonth(date, language, zone)} ${monthAbbrev(date, language, zone)}`;
}

function twoDigitYear(date: Date, zone: LedgerZone): string {
    return String(zonedCalendar(zone).parts(date.getTime()).year % 100).padStart(2, "0");
}

/** Ends are exclusive; the label is not. */
export function budgetWindowLabel(window: BudgetWindow, type: number, language: Language = runtimeLanguage()): string {
    const zone = window.zone ?? DEVICE_ZONE;
    if (type === BUDGET_TYPE.day) {
        return `${dayMonth(window.start, language, zone)} ${zonedCalendar(zone).parts(window.start.getTime()).year}`;
    }
    const last = zonedCalendar(zone).addDays(window.end, -1);
    if (type === BUDGET_TYPE.year) {
        return `${dayMonth(window.start, language, zone)} ${twoDigitYear(window.start, zone)} – ${dayMonth(last, language, zone)} ${twoDigitYear(last, zone)}`;
    }
    return `${dayMonth(window.start, language, zone)} – ${dayMonth(last, language, zone)}`;
}

/**
 * A catalog key, not the phrase: the widget shouts it and the app puts it
 * mid-sentence, so casing is the caller's.
 */
export function budgetPeriodPhrase(type: number): TranslationKey {
    switch (type) {
        case BUDGET_TYPE.day: {
            return "budgets.period.day";
        }
        case BUDGET_TYPE.week: {
            return "budgets.period.week";
        }
        case BUDGET_TYPE.month: {
            return "budgets.period.month";
        }
        case BUDGET_TYPE.year: {
            return "budgets.period.year";
        }
        default: {
            return "budgets.period.other";
        }
    }
}

/**
 * A chip's title-cased label. A separate key from `budgetPeriodPhrase`, not one string
 * cased at the call site, which breaks in the first locale where case carries meaning.
 */
export function budgetPeriodName(type: number): TranslationKey {
    switch (type) {
        case BUDGET_TYPE.day: {
            return "budgets.periodName.day";
        }
        case BUDGET_TYPE.week: {
            return "budgets.periodName.week";
        }
        case BUDGET_TYPE.year: {
            return "budgets.periodName.year";
        }
        default: {
            return "budgets.periodName.month";
        }
    }
}

/** The cadence mid-sentence: "a month", "al mes". */
export function budgetPeriodCadence(type: number): TranslationKey {
    switch (type) {
        case BUDGET_TYPE.day: {
            return "budgets.periodPhrase.day";
        }
        case BUDGET_TYPE.week: {
            return "budgets.periodPhrase.week";
        }
        case BUDGET_TYPE.year: {
            return "budgets.periodPhrase.year";
        }
        default: {
            return "budgets.periodPhrase.month";
        }
    }
}

/** The limit as saved, when no rate converts it: nothing can be measured against it. */
export function unpricedLimit(budget: { currency: string | null; exact: boolean; limit: number; storedLimit: number }) {
    return !budget.exact && budget.limit === 0 && budget.currency
        ? { amount: budget.storedLimit, currency: budget.currency }
        : null;
}

/** What the limit sheet opens on. A limit no rate converts is edited in its own currency. */
export function editedLimit(budget: Parameters<typeof unpricedLimit>[0]) {
    const own = unpricedLimit(budget);
    return own ? { currency: own.currency, limit: own.amount } : { limit: budget.limit };
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function clamp01(value: number): number {
    if (Number.isNaN(value)) {
        return 0;
    }
    return Math.max(0, Math.min(1, value));
}

export interface BudgetPace {
    /** Continuous fraction of the window already elapsed, clamped [0, 1]. */
    elapsed: number;
    /** Fraction of the window's time still remaining, in whole days. */
    remaining: number;
}

/** `remaining` counts the current day as consumed, so the marker leads spending. */
export function budgetPace(window: BudgetWindow, now: Date): BudgetPace {
    const totalMs = window.end.getTime() - window.start.getTime();
    const elapsedMs = now.getTime() - window.start.getTime();
    if (totalMs <= 0) {
        return { elapsed: 1, remaining: 0 };
    }
    const totalDays = Math.max(1, Math.round(totalMs / DAY_MS));
    const daysPast = Math.max(0, daysBetween(window.start.getTime(), startOfLocalDay(now.getTime(), window.zone))) + 1;
    return {
        elapsed: clamp01(elapsedMs / totalMs),
        remaining: clamp01((totalDays - daysPast) / totalDays),
    };
}

/**
 * Counted forward from today's midnight: flooring milliseconds since the window opened
 * reads an hour short for the first local day after a clock shift.
 */
export function daysLeftInWindow(window: BudgetWindow, now: Date): number {
    return Math.max(0, daysBetween(startOfLocalDay(now.getTime(), window.zone), window.end.getTime()));
}

/** Whole hours remaining in a daily window, rounded up so the last part-hour still counts as one. */
export function hoursLeftInDay(window: BudgetWindow, now: Date): number {
    return Math.max(0, Math.ceil((window.end.getTime() - now.getTime()) / HOUR_MS));
}

export function budgetTimeLeftLabel(window: BudgetWindow, type: number, now: Date, t: TranslateFn): string {
    if (type === BUDGET_TYPE.day) {
        return t("budgetTime.hoursLeft", { count: hoursLeftInDay(window, now) });
    }
    return t("budgetTime.daysLeft", { count: daysLeftInWindow(window, now) });
}

export function leftPerDay(leftover: number, window: BudgetWindow, now: Date): number {
    return leftover / Math.max(1, daysLeftInWindow(window, now));
}

export interface BudgetDetailPace {
    closed: boolean;
    /** Null when the window is closed or already over, where a rate says nothing. */
    perDay: number | null;
}

export function budgetDetailPace(
    budget: { leftover: number; overBudget: boolean; window: BudgetWindow },
    now: Date,
    periodOffset: number
): BudgetDetailPace {
    const closed = periodOffset < 0;
    return {
        closed,
        perDay: closed || budget.overBudget ? null : leftPerDay(budget.leftover, budget.window, now),
    };
}

/** How far spending runs ahead of an even spread of `amount` across the window; 0 when on or under pace. */
export function overPace(spent: number, amount: number, window: BudgetWindow, now: Date): number {
    return Math.max(0, spent - amount * budgetPace(window, now).elapsed);
}
