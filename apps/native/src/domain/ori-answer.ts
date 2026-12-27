import type { QuestionPeriod, VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { decimalsFor } from "@outlayr/money/currency";
import { COUNTED_WHOLE, countedParts, wholeValues } from "@outlayr/money/installments-by-month";
import type { InstallmentPosition, SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import { roundMoney } from "@outlayr/money/round";
import { allocationsFor } from "@outlayr/money/split";
import type { PartsByEntry } from "@outlayr/money/split";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { Language } from "@/i18n/languages";

import { formatRelativeDay, formatTargetDate } from "./dates";
import { categoryBreakdownWithin, windowEnd, windowLabel, windowStart } from "./insights";
import type { CategoryMeta, InsightsCalendar, InsightsContribution } from "./insights";
import { nameKey } from "./voice-entry";

export type OriMeasureSubject = "spent" | "income" | "net";

export interface OriCategoryRow {
    kind: "category";
    id: string;
    name: string;
    amount: number;
    color: string;
}

export interface OriOtherRow {
    kind: "other";
    amount: number;
}

export interface OriEntryRow {
    kind: "entry";
    id: string;
    /** Set when the row is one installment of the entry. */
    installment: InstallmentPosition | null;
    key: string;
    name: string;
    date: Date;
    amount: number;
    /** The entry's own currency when no rate converts it; the display currency otherwise. */
    currency: string | null;
}

export interface OriFlowRow {
    direction: "in" | "out";
    kind: "flow";
    amount: number;
}

export type OriMeasureRow = OriCategoryRow | OriOtherRow | OriEntryRow | OriFlowRow;

export interface OriUnknownName {
    kind: "account" | "category";
    name: string;
}

export interface OriPreviousPeriod {
    label: string;
    total: number;
}

export interface OriMeasureAnswer {
    currency: string;
    entries: number;
    /** False when a matching row in the asked window has no rate, so the total leaves it out. */
    exact: boolean;
    periodLabel: string;
    previous: OriPreviousPeriod | null;
    rows: readonly OriMeasureRow[];
    scopeName: string | null;
    subject: OriMeasureSubject;
    total: number;
    /** Set when the ledger has no such name; the figures are then meaningless. */
    unknown: OriUnknownName | null;
}

export interface OriValuation {
    displayCurrency: string;
    rates: RateTable;
}

export interface OriTransactionRow {
    accountId: string | null;
    amount: number;
    amountUsd: number | null;
    categoryId: string | null;
    currency: string | null;
    date: Date;
    details: string | null;
    exchangeRate: number | null;
    exchangeRateType: string | null;
    id: string;
    income: boolean;
    note: string;
}
export interface OriNamedAccount {
    id: string;
    name: string;
}

export interface OriWindow {
    end: Date;
    label: string;
    /** The one before it, for a period the calendar names; a stretch of dates has none. */
    previous: { end: Date; label: string; start: Date } | null;
    start: Date;
}

export interface OriMeasureInput {
    accounts: readonly OriNamedAccount[];
    calendar: InsightsCalendar;
    categoriesById: ReadonlyMap<string, CategoryMeta>;
    language: Language;
    now: Date;
    parts: PartsByEntry;
    question: VoiceQuestion;
    schedules?: SchedulesByPurchase;
    transactions: readonly OriTransactionRow[];
    valuation: OriValuation;
}
interface OriContribution extends InsightsContribution {
    id: string;
    installment: InstallmentPosition | null;
    key: string;
    note: string;
    /** The part's amount in the entry's own currency, for showing an unvalued entry as logged. */
    ownAmount: number;
    currency: string | null;
}
export interface OriFilters {
    accountIds: ReadonlySet<string> | null;
    categoryIds: ReadonlySet<string> | null;
    matching: string | null;
    scopeName: string | null;
    unknown: OriUnknownName | null;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;
const COMBINING_MARKS = /\p{M}/gu;

export function foldOriText(value: string): string {
    return value.trim().normalize("NFD").replaceAll(COMBINING_MARKS, "").toLowerCase();
}

function isoDayStart(day: string, zone: LedgerZone): Date | null {
    const match = ISO_DAY.exec(day);
    if (match === null) {
        return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const date = Number(match[3]);
    const at = zonedCalendar(zone).at(year, month, date);
    return Number.isNaN(at.getTime()) ? null : at;
}

function calendarWindow(
    unit: Extract<QuestionPeriod, { kind: "calendar" }>["unit"],
    offset: number,
    now: Date,
    calendar: InsightsCalendar,
    language: Language
): Omit<OriWindow, "previous"> {
    if (unit !== "day") {
        return {
            end: windowEnd(unit, now, offset, calendar),
            label: windowLabel(unit, offset, now, calendar, language),
            start: windowStart(unit, now, offset, calendar),
        };
    }
    const zone = calendar.zone ?? DEVICE_ZONE;
    const { addDays, startOfDay } = zonedCalendar(zone);
    const start = startOfDay(addDays(startOfDay(now), offset));
    return { end: startOfDay(addDays(start, 1)), label: formatRelativeDay(start, now, language, zone), start };
}

export function resolveOriWindow(
    period: QuestionPeriod | null,
    now: Date,
    calendar: InsightsCalendar,
    language: Language
): OriWindow {
    if (period?.kind === "range") {
        const zone = calendar.zone ?? DEVICE_ZONE;
        const start = isoDayStart(period.from, zone);
        const last = isoDayStart(period.to, zone);
        if (start !== null && last !== null) {
            const { addDays, startOfDay } = zonedCalendar(zone);
            const from = formatTargetDate(start, language, zone);
            return {
                end: startOfDay(addDays(last, 1)),
                label: period.from === period.to ? from : `${from} - ${formatTargetDate(last, language, zone)}`,
                previous: null,
                start,
            };
        }
    }
    const { offset, unit } = period?.kind === "calendar" ? period : { offset: 0, unit: "month" as const };
    return {
        ...calendarWindow(unit, offset, now, calendar, language),
        previous: calendarWindow(unit, offset - 1, now, calendar, language),
    };
}

/** Everything with that name: the ledger allows duplicates, and picking one would answer about the wrong one. */
export function named<T extends { name: string | null }>(name: string, candidates: Iterable<T>): T[] {
    const all = [...candidates];
    const matchesBy = (key: (value: string) => string) => {
        const wanted = key(name);
        return wanted === ""
            ? []
            : all.filter((candidate) => candidate.name !== null && key(candidate.name) === wanted);
    };
    const exact = matchesBy(foldOriText);
    return exact.length > 0 ? exact : matchesBy(nameKey);
}

export function namedCategories(
    name: string,
    categoriesById: ReadonlyMap<string, CategoryMeta>,
    subject: OriMeasureSubject
): CategoryMeta[] {
    const matches = named(name, categoriesById.values());
    const sameSide = matches.filter(({ income }) => income === (subject === "income"));
    return subject === "net" || sameSide.length === 0 ? matches : sameSide;
}

export function categoryScope(
    roots: readonly CategoryMeta[],
    categoriesById: ReadonlyMap<string, CategoryMeta>
): Set<string> {
    const ids = new Set<string>(roots.map(({ id }) => id));
    let changed = true;
    while (changed) {
        changed = false;
        for (const candidate of categoriesById.values()) {
            if (candidate.parentId !== null && ids.has(candidate.parentId) && !ids.has(candidate.id)) {
                ids.add(candidate.id);
                changed = true;
            }
        }
    }
    return ids;
}

export function resolveFilters(
    question: VoiceQuestion,
    subject: OriMeasureSubject,
    categoriesById: ReadonlyMap<string, CategoryMeta>,
    accounts: readonly OriNamedAccount[]
): OriFilters {
    const { accountName, categoryName } = question;
    const none: OriFilters = { accountIds: null, categoryIds: null, matching: null, scopeName: null, unknown: null };
    const asked = categoryName === null ? [] : namedCategories(categoryName, categoriesById, subject);
    if (categoryName !== null && asked.length === 0) {
        return { ...none, unknown: { kind: "category", name: categoryName } };
    }
    const held = accountName === null ? [] : named(accountName, accounts);
    if (accountName !== null && held.length === 0) {
        return { ...none, unknown: { kind: "account", name: accountName } };
    }
    const scope = [asked[0]?.name, held[0]?.name, question.matching].filter((name) => name != null);
    return {
        accountIds: accountName === null ? null : new Set(held.map(({ id }) => id)),
        categoryIds: categoryName === null ? null : categoryScope(asked, categoriesById),
        matching: question.matching === null ? null : foldOriText(question.matching),
        scopeName: scope.length === 0 ? null : scope.join(" · "),
        unknown: null,
    };
}

/** Balances and budgets are only known as they stand today. */
export function coversNow(question: VoiceQuestion, now: Date, calendar: InsightsCalendar, language: Language): boolean {
    if (question.period === null) {
        return true;
    }
    const { end, start } = resolveOriWindow(question.period, now, calendar, language);
    return start <= now && now < end;
}

export function matchesText(texts: readonly (string | null)[], matching: string): boolean {
    return texts.some((text) => text !== null && foldOriText(text).includes(matching));
}

function within(rows: readonly OriContribution[], start: Date, end: Date, now: Date): OriContribution[] {
    return rows.filter(({ date }) => date >= start && date < end && date <= now);
}

function sumOf(rows: readonly OriContribution[]): number {
    return rows.reduce((sum, row) => sum + row.amount, 0);
}

function categoryRows(
    rows: readonly OriContribution[],
    categoriesById: ReadonlyMap<string, CategoryMeta>,
    subject: "spent" | "income",
    window: OriWindow,
    total: number,
    input: OriMeasureInput
): OriMeasureRow[] {
    const bounds = { end: window.end.getTime(), start: window.start.getTime() };
    const top = categoryBreakdownWithin(rows, categoriesById, subject, bounds, input.now).slice(0, 3);
    const largest = top.map(({ amount, color, id }): OriMeasureRow => ({
        amount,
        color,
        id,
        kind: "category",
        name: categoriesById.get(id)?.name ?? "",
    }));
    const topTotal = top.reduce((sum, { amount }) => sum + amount, 0);
    const rest = roundMoney(total - topTotal, decimalsFor(input.valuation.displayCurrency));
    return rest > 0 ? [...largest, { amount: rest, kind: "other" }] : largest;
}

/** The biggest entries, a split one counted only for the parts asked about. */
function entryRows(
    rows: readonly OriContribution[],
    categoriesById: ReadonlyMap<string, CategoryMeta>,
    displayedCurrency: string
): OriMeasureRow[] {
    const byKey = new Map<string, OriEntryRow>();
    for (const { amount, categoryId, currency, date, id, installment, key, note, ownAmount, unvalued } of rows) {
        const seen = byKey.get(key);
        const categoryName = categoryId === null ? null : (categoriesById.get(categoryId)?.name ?? null);
        const value = unvalued ? ownAmount : amount;
        byKey.set(key, {
            amount: value + (seen?.amount ?? 0),
            currency: unvalued ? currency : displayedCurrency,
            date,
            id,
            installment,
            key,
            kind: "entry",
            name: seen?.name ?? (note.trim() || (categoryName ?? "")),
        });
    }
    return [...byKey.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);
}

export function buildMeasureAnswer(subject: OriMeasureSubject, input: OriMeasureInput): OriMeasureAnswer {
    const { accounts, calendar, categoriesById, language, now, parts, question, transactions, valuation } = input;
    const { schedules = COUNTED_WHOLE } = input;
    const { displayCurrency: currency, rates } = valuation;
    const window = resolveOriWindow(question.period, now, calendar, language);
    const filters = resolveFilters(question, subject, categoriesById, accounts);
    const { accountIds, categoryIds, matching, scopeName, unknown } = filters;
    const values = wholeValues(transactions, schedules, currency, rates);
    const asked = transactions
        .map((row, index) => {
            const value = values[index] ?? null;
            return {
                ...row,
                amount: value ?? 0,
                originalAmount: row.amount,
                unvalued: value === null,
            };
        })
        .filter(
            (row) =>
                unknown === null &&
                (subject === "net" || row.income === (subject === "income")) &&
                (accountIds === null || (row.accountId !== null && accountIds.has(row.accountId))) &&
                (matching === null || matchesText([row.note, row.details], matching))
        );
    const contributions = asked
        .flatMap((row): OriContribution[] => {
            const cut = (amount: number, code: string) => {
                const whole = { amount, categoryId: row.categoryId, date: row.date, id: row.id };
                return countedParts(whole, allocationsFor(whole, parts.get(row.id) ?? []), schedules.get(row.id), code);
            };
            const own = cut(row.originalAmount, row.currency ?? currency);
            return cut(row.amount, currency).flatMap(({ allocations, date, installment, key }, at) =>
                allocations.map(({ amount, categoryId }, index) => ({
                    amount,
                    categoryId,
                    currency: row.currency,
                    date,
                    id: row.id,
                    income: row.income,
                    installment,
                    key,
                    note: row.note,
                    ownAmount: own[at]?.allocations[index]?.amount ?? row.originalAmount,
                    parentId: categoryId === null ? null : (categoriesById.get(categoryId)?.parentId ?? null),
                    unvalued: row.unvalued,
                }))
            );
        })
        .filter(({ categoryId }) => categoryIds === null || (categoryId !== null && categoryIds.has(categoryId)));

    const current = within(contributions, window.start, window.end, now);
    const exact = !current.some((row) => row.unvalued);
    const { previous } = window;
    const moneyIn = sumOf(current.filter((row) => row.income));
    const moneyOut = sumOf(current.filter((row) => !row.income));
    const answer = {
        currency,
        entries: new Set(current.map(({ id }) => id)).size,
        exact,
        periodLabel: window.label,
        previous:
            previous === null || subject === "net"
                ? null
                : {
                      label: previous.label,
                      total: sumOf(within(contributions, previous.start, previous.end, now)),
                  },
        scopeName,
        subject,
        unknown,
    };
    if (subject === "net") {
        const flows: OriMeasureRow[] = [
            { amount: moneyIn, direction: "in", kind: "flow" },
            { amount: moneyOut, direction: "out", kind: "flow" },
        ];
        return { ...answer, rows: current.length === 0 ? [] : flows, total: moneyIn - moneyOut };
    }
    const total = subject === "income" ? moneyIn : moneyOut;
    const rows =
        scopeName === null
            ? categoryRows(current, categoriesById, subject, window, total, input)
            : entryRows(current, categoriesById, currency);
    return { ...answer, rows, total };
}
