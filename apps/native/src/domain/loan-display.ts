import { loanDueDate } from "@outlayr/money/loan";
import type { LoanTerms } from "@outlayr/money/loan";
import type { LedgerZone, ZonedCalendar } from "@outlayr/money/zoned-calendar";

import type { TranslateFn } from "@/i18n/context";

import { daysBetween, startOfLocalDay } from "./local-day";

export function impliedPaidCount(terms: LoanTerms, trackedSince: Date, calendar: ZonedCalendar): number {
    const term = Math.max(0, terms.termMonths);
    const trackedDay = calendar.dayKey(trackedSince.getTime());
    let count = 0;
    for (let k = 1; k <= term; k += 1) {
        if (calendar.dayKey(loanDueDate(terms, k, calendar).getTime()) >= trackedDay) {
            break;
        }
        count += 1;
    }
    return count;
}

export function relativeLoanDue(t: TranslateFn, due: Date, nowMs: number, zone: LedgerZone): string {
    const days = daysBetween(startOfLocalDay(nowMs, zone), startOfLocalDay(due.getTime(), zone));
    if (days < 0) {
        return t("loans.relative.late", { count: -days });
    }
    if (days === 0) {
        return t("loans.relative.today");
    }
    if (days === 1) {
        return t("loans.relative.tomorrow");
    }
    return t("loans.relative.inDays", { count: days });
}

/** First due date on or after today, or the last due date when every installment is past. */
export function nextPreviewDue(terms: LoanTerms, calendar: ZonedCalendar, nowMs: number): Date {
    const term = Math.max(1, terms.termMonths);
    const todayKey = calendar.dayKey(nowMs);
    for (let k = 1; k <= term; k += 1) {
        const due = loanDueDate(terms, k, calendar);
        if (calendar.dayKey(due.getTime()) >= todayKey) {
            return due;
        }
    }
    return loanDueDate(terms, term, calendar);
}
