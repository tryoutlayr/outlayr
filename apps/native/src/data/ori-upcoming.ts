import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { sumValuedIn } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { foldFees } from "@/domain/day-sections";
import type { CategoryMeta, InsightsCalendar } from "@/domain/insights";
import { matchesText, resolveFilters, resolveOriWindow } from "@/domain/ori-answer";
import type { OriNamedAccount, OriUnknownName, OriValuation } from "@/domain/ori-answer";
import { chargesBetween, upcomingBoundary } from "@/domain/upcoming";
import type { Language } from "@/i18n/languages";

import type { DuePayment } from "./due-payments";
import { dueBetween } from "./due-payments";
import type { TransactionWithCategory } from "./transactions";
import { transactionsWithoutDues } from "./upcoming-merge";

const DAYS_AHEAD = 30;
const ROWS_SHOWN = 5;

export interface OriUpcomingRow {
    amount: number;
    date: Date;
    key: string;
    name: string;
}

export interface OriUpcomingAnswer {
    count: number;
    currency: string;
    /** Null when no period was asked for, which reads as the next 30 days. */
    periodLabel: string | null;
    rows: readonly OriUpcomingRow[];
    scopeName: string | null;
    total: number;
    unknown: OriUnknownName | null;
}

export interface OriUpcomingInput {
    /** The account each scheduled entry is on; the upcoming read leaves it out. */
    accountOf: ReadonlyMap<string, string | null>;
    accounts: readonly OriNamedAccount[];
    calendar: InsightsCalendar;
    categoriesById: ReadonlyMap<string, CategoryMeta>;
    dues: readonly DuePayment[];
    language: Language;
    now: Date;
    question: VoiceQuestion;
    transactions: readonly TransactionWithCategory[];
    valuation: OriValuation;
}

/** Counts every charge a schedule makes in the window, the way the Upcoming screen's own total does. */
export function buildUpcomingAnswer(input: OriUpcomingInput): OriUpcomingAnswer {
    const { accountOf, accounts, calendar, categoriesById, dues, language, now, question, transactions } = input;
    const { displayCurrency: currency, rates } = input.valuation;
    const zone = calendar.zone ?? DEVICE_ZONE;
    const today = zonedCalendar(zone).startOfDay(now);
    const window = question.period === null ? null : resolveOriWindow(question.period, now, calendar, language);
    const later = window !== null && window.start > today;
    const from = later ? window.start : today;
    const to = window?.end ?? upcomingBoundary(today, DAYS_AHEAD, zone);
    const { accountId, categoryIds, matching, scopeName, unknown } = resolveFilters(
        question,
        "spent",
        categoriesById,
        accounts
    );

    const charges = chargesBetween(
        foldFees(transactionsWithoutDues(transactions, dues).filter((row) => row.transferId === null)),
        now,
        from,
        to,
        zone
    )
        .filter(
            (row) =>
                (accountId === null || accountOf.get(row.id) === accountId) &&
                (categoryIds === null || (row.categoryId !== null && categoryIds.has(row.categoryId))) &&
                (matching === null || matchesText([row.note], matching))
        )
        .map((row) => ({
            date: row.date,
            key: `${row.id}:${row.date.getTime()}`,
            name: row.note.trim() || (row.categoryName ?? ""),
            parts: [row, ...(row.fees ?? [])].map((part) => ({ ...part, date: row.date })),
        }));
    const payments = dueBetween(dues, from, to)
        // An installment that is already late belongs to now, not to a window that opens later.
        .filter((due) => !later || due.dueOn >= from)
        .filter(
            (due) =>
                (accountId === null || due.accountId === accountId) &&
                categoryIds === null &&
                (matching === null || matchesText([due.name], matching))
        )
        .map((due) => ({
            date: due.dueOn,
            key: due.id,
            name: due.name,
            parts: [{ ...due, amountUsd: due.amountUsd ?? null }],
        }));

    const entries =
        unknown !== null || to <= from
            ? []
            : [...charges, ...payments]
                  .map(({ parts, ...entry }) => ({
                      ...entry,
                      amount: sumValuedIn(parts, currency, rates),
                  }))
                  .sort((a, b) => a.date.getTime() - b.date.getTime() || a.key.localeCompare(b.key));
    return {
        count: entries.length,
        currency,
        periodLabel: window?.label ?? null,
        rows: entries.slice(0, ROWS_SHOWN),
        scopeName,
        total: entries.reduce((sum, { amount }) => sum + amount, 0),
        unknown,
    };
}
