import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { currencyTotals } from "@outlayr/money/currency-totals";
import type { CurrencyEntry } from "@outlayr/money/currency-totals";
import { rowsByPart } from "@outlayr/money/split";
import type { PartsByEntry } from "@outlayr/money/split";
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
/** Far enough for whatever comes once a year. */
const NEXT_DAYS_AHEAD = 366;
const ROWS_SHOWN = 5;

export interface OriMoney {
    amount: number;
    currency: string;
}

export interface OriUpcomingRow extends OriMoney {
    date: Date;
    key: string;
    name: string;
}

export interface OriUpcomingAnswer {
    count: number;
    /** One payment is asked about and no period, so each schedule shows only its next charge. */
    next: boolean;
    /** Null when no period was asked for, which reads as the next 30 days. */
    periodLabel: string | null;
    rows: readonly OriUpcomingRow[];
    scopeName: string | null;
    /** One for each currency that cannot be converted, as the Upcoming screen lists them. Empty when nothing is due. */
    totals: readonly OriMoney[];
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
    parts: PartsByEntry;
    question: VoiceQuestion;
    transactions: readonly TransactionWithCategory[];
    valuation: OriValuation;
}

/** Counts every charge a schedule makes in the window, the way the Upcoming screen's own total does. */
export function buildUpcomingAnswer(input: OriUpcomingInput): OriUpcomingAnswer {
    const { accountOf, accounts, calendar, categoriesById, dues, language, now, parts, question, transactions } = input;
    const { displayCurrency: currency, rates } = input.valuation;
    const zone = calendar.zone ?? DEVICE_ZONE;
    const today = zonedCalendar(zone).startOfDay(now);
    const { accountIds, categoryIds, matching, scopeName, unknown } = resolveFilters(
        question,
        "spent",
        categoriesById,
        accounts
    );
    const next = question.period === null && scopeName !== null;
    const window = question.period === null ? null : resolveOriWindow(question.period, now, calendar, language);
    const later = window !== null && window.start > today;
    const from = later ? window.start : today;
    const to = window?.end ?? upcomingBoundary(today, next ? NEXT_DAYS_AHEAD : DAYS_AHEAD, zone);
    const onAccount = (id: string | null | undefined) => accountIds === null || (id != null && accountIds.has(id));
    const inCategory = (id: string | null) => categoryIds === null || (id !== null && categoryIds.has(id));
    const inWords = (text: string) => matching === null || matchesText([text], matching);
    const moneyOf = (rows: readonly CurrencyEntry[]) =>
        currencyTotals(rows, currency, rates).map((bucket) => ({
            amount: Math.abs(bucket.amount),
            currency: bucket.currencyCode,
        }));

    const charges = chargesBetween(
        foldFees(transactionsWithoutDues(transactions, dues).filter((row) => row.transferId === null)),
        now,
        from,
        to,
        zone
    )
        .filter((row) => onAccount(accountOf.get(row.id)) && inWords(row.note))
        .map((row) => ({
            date: row.date,
            key: `${row.id}:${row.date.getTime()}`,
            name: row.note.trim() || (row.categoryName ?? ""),
            schedule: row.id,
            owed: rowsByPart([row, ...(row.fees ?? [])], parts, ({ id }) => id)
                .filter(({ categoryId }) => inCategory(categoryId))
                .map((part): CurrencyEntry => ({ ...part, date: row.date })),
        }));
    const payments = dueBetween(dues, from, to)
        // An installment that is already late belongs to now, not to a window that opens later.
        .filter((due) => !later || due.dueOn >= from)
        .filter((due) => categoryIds === null && onAccount(due.accountId) && inWords(due.name))
        .map((due) => ({
            date: due.dueOn,
            key: due.id,
            name: due.name,
            owed: [due],
            schedule: due.kind === "cuota" ? due.planId : due.id,
        }));

    const listed =
        unknown !== null || to <= from
            ? []
            : [...charges, ...payments]
                  .filter(({ owed }) => owed.length > 0)
                  .sort((a, b) => a.date.getTime() - b.date.getTime() || a.key.localeCompare(b.key));
    const seen = new Set<string>();
    const entries = next ? listed.filter(({ schedule }) => !seen.has(schedule) && seen.add(schedule)) : listed;
    return {
        count: entries.length,
        next,
        periodLabel: window?.label ?? null,
        rows: entries.slice(0, ROWS_SHOWN).flatMap(({ date, key, name, owed }) => {
            const [money] = moneyOf(owed);
            return money === undefined ? [] : [{ date, key, name, ...money }];
        }),
        scopeName,
        // Together, never one by one: each conversion rounds, and the sum would drift from the screen's.
        totals: entries.length === 0 ? [] : moneyOf(entries.flatMap(({ owed }) => owed)),
        unknown,
    };
}
