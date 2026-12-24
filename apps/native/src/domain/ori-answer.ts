import type { QuestionPeriod, VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { rowsByPart } from "@outlayr/money/split";
import type { PartsByEntry } from "@outlayr/money/split";
import { valueDatedRowsIn } from "@outlayr/money/valuation";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { Language } from "@/i18n/languages";

import { formatRelativeDay, formatTargetDate } from "./dates";
import { categoryBreakdownWithin, windowEnd, windowLabel, windowStart } from "./insights";
import type { CategoryMeta, InsightsCalendar, InsightsContribution } from "./insights";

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
    name: string;
    date: Date;
    amount: number;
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
    transactions: readonly OriTransactionRow[];
    valuation: OriValuation;
}
interface OriContribution extends InsightsContribution {
    id: string;
    note: string;
}
export interface OriFilters {
    accountId: string | null;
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

export function findCategory(
    name: string,
    categoriesById: ReadonlyMap<string, CategoryMeta>,
    subject: OriMeasureSubject
): CategoryMeta | null {
    const wanted = foldOriText(name);
    if (wanted === "") {
        return null;
    }
    const matches = [...categoriesById.values()].filter(
        (category) => category.name !== null && foldOriText(category.name) === wanted
    );
    if (matches.length === 0) {
        return null;
    }
    if (subject === "income") {
        return matches.find((category) => category.income) ?? matches[0] ?? null;
    }
    if (subject === "spent") {
        return matches.find((category) => !category.income) ?? matches[0] ?? null;
    }
    return matches[0] ?? null;
}

export function categoryScope(category: CategoryMeta, categoriesById: ReadonlyMap<string, CategoryMeta>): Set<string> {
    const ids = new Set<string>([category.id]);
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

export function findAccount<Account extends OriNamedAccount>(
    name: string,
    accounts: readonly Account[]
): Account | null {
    const wanted = foldOriText(name);
    if (wanted === "") {
        return null;
    }
    return accounts.find((account) => foldOriText(account.name) === wanted) ?? null;
}
export function resolveFilters(
    question: VoiceQuestion,
    subject: OriMeasureSubject,
    categoriesById: ReadonlyMap<string, CategoryMeta>,
    accounts: readonly OriNamedAccount[]
): OriFilters {
    const { accountName, categoryName } = question;
    const none: OriFilters = { accountId: null, categoryIds: null, matching: null, scopeName: null, unknown: null };
    const category = categoryName === null ? null : findCategory(categoryName, categoriesById, subject);
    if (categoryName !== null && category === null) {
        return { ...none, unknown: { kind: "category", name: categoryName } };
    }
    const account = accountName === null ? null : findAccount(accountName, accounts);
    if (accountName !== null && account === null) {
        return { ...none, unknown: { kind: "account", name: accountName } };
    }
    const scope = [category?.name, account?.name, question.matching].filter((name) => name != null);
    return {
        accountId: account?.id ?? null,
        categoryIds: category === null ? null : categoryScope(category, categoriesById),
        matching: question.matching === null ? null : foldOriText(question.matching),
        scopeName: scope.length === 0 ? null : scope.join(" · "),
        unknown: null,
    };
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
    const named = top.map(({ amount, color, id }): OriMeasureRow => ({
        amount,
        color,
        id,
        kind: "category",
        name: categoriesById.get(id)?.name ?? "",
    }));
    const topTotal = top.reduce((sum, { amount }) => sum + amount, 0);
    const rest = roundMoney(total - topTotal, decimalsFor(input.valuation.displayCurrency));
    return rest > 0 ? [...named, { amount: rest, kind: "other" }] : named;
}

/** The biggest entries, a split one counted only for the parts asked about. */
function entryRows(
    rows: readonly OriContribution[],
    categoriesById: ReadonlyMap<string, CategoryMeta>
): OriMeasureRow[] {
    const byId = new Map<string, OriEntryRow>();
    for (const { amount, categoryId, date, id, note } of rows) {
        const seen = byId.get(id);
        const categoryName = categoryId === null ? null : (categoriesById.get(categoryId)?.name ?? null);
        byId.set(id, {
            amount: amount + (seen?.amount ?? 0),
            date,
            id,
            kind: "entry",
            name: seen?.name ?? (note.trim() || (categoryName ?? "")),
        });
    }
    return [...byId.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);
}

export function buildMeasureAnswer(subject: OriMeasureSubject, input: OriMeasureInput): OriMeasureAnswer {
    const { accounts, calendar, categoriesById, language, now, parts, question, transactions, valuation } = input;
    const { displayCurrency: currency, rates } = valuation;
    const window = resolveOriWindow(question.period, now, calendar, language);
    const filters = resolveFilters(question, subject, categoriesById, accounts);
    const { accountId, categoryIds, matching, scopeName, unknown } = filters;
    const values = valueDatedRowsIn(transactions, currency, rates);
    const asked = transactions
        .map((row, index) => ({ ...row, amount: values[index] ?? 0 }))
        .filter(
            (row) =>
                unknown === null &&
                (subject === "net" || row.income === (subject === "income")) &&
                (accountId === null || row.accountId === accountId) &&
                (matching === null || matchesText([row.note, row.details], matching))
        );
    const contributions = rowsByPart(asked, parts, (row) => row.id)
        .map((row): OriContribution => ({
            amount: row.amount,
            categoryId: row.categoryId,
            date: row.date,
            id: row.id,
            income: row.income,
            note: row.note,
            parentId: row.categoryId === null ? null : (categoriesById.get(row.categoryId)?.parentId ?? null),
        }))
        .filter(({ categoryId }) => categoryIds === null || (categoryId !== null && categoryIds.has(categoryId)));

    const current = within(contributions, window.start, window.end, now);
    const { previous } = window;
    const moneyIn = sumOf(current.filter((row) => row.income));
    const moneyOut = sumOf(current.filter((row) => !row.income));
    const answer = {
        currency,
        entries: new Set(current.map(({ id }) => id)).size,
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
            : entryRows(current, categoriesById);
    return { ...answer, rows, total };
}
