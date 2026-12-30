import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { decimalsFor } from "@outlayr/money/currency";
import { schedulesOf } from "@outlayr/money/installment-books";
import { countedParts, wholeValues } from "@outlayr/money/installments-by-month";
import type { InstallmentPosition, PurchaseSchedule, SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import { limitRatesOf, rateTableOf, settingsOf, zoneOf, byAccountOrder, bySeq } from "@outlayr/money/ledger-view";
import type { LedgerOpening } from "@outlayr/money/ledger-view";
import { DAY_MS, dayStart, isoDay, wall, wallMidnight } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { lastBy } from "@outlayr/money/memo";
import { roundMoney } from "@outlayr/money/round";
import { allocationsFor, partsByEntry, rowsByPart } from "@outlayr/money/split";
import { valueDatedRowsIn } from "@outlayr/money/valuation";
import type { RateTable } from "@outlayr/money/valuation";

import type { Period } from "./dashboard-series-period";
import type { LedgerBooks } from "./ledger-books";

export const UNCATEGORIZED_ID = "uncategorized";
export const UNCATEGORIZED_NAME = "Uncategorized";
export const NEUTRAL_COLOR = "#767676";

export interface LedgerRow {
    accountId: string | null;
    amount: number;
    at: number;
    categoryId: string | null;
    /** The entry's own currency, which `original` is in. */
    currency: string;
    day: string;
    feeFor: string | null;
    id: string;
    income: boolean;
    /** Set on a row that counts one installment of a purchase, which only `Ledger.spending` holds. */
    installment: InstallmentPosition | null;
    /** The entry's `id`, or one per installment. A split's parts share it. */
    key: string;
    note: string;
    original: number;
    parentId: string | null;
    topId: string;
    /** No rate converts it: `amount` is 0, so totals leave it out and the row shows `original`. */
    unvalued: boolean;
}

export interface LedgerTransfer {
    amount: number;
    arrived: number;
    arrivedCurrency: string;
    at: number;
    day: string;
    fromId: string;
    id: string;
    sent: number;
    sentCurrency: string;
    toId: string;
    /** No rate converts what was sent: `amount` is 0 and the row shows `sent`. */
    unvalued: boolean;
}

export interface LedgerCategory {
    color: string;
    id: string;
    name: string;
}

export interface BudgetTarget extends LedgerCategory {
    topId: string;
}

export interface Expense extends ExpenseContribution {
    day: string;
    /** The entry's; a split's parts share it. */
    id: string;
}

export interface Ledger {
    accounts: ReadonlyMap<string, { currency: string; name: string }>;
    books: LedgerBooks;
    budgetTargets: ReadonlyMap<string, BudgetTarget>;
    categories: ReadonlyMap<string, LedgerCategory>;
    currency: string;
    /** From `spending`. */
    expensesByCategory: ReadonlyMap<string, readonly Expense[]>;
    firstDayOfMonth: number;
    firstWeekday: number;
    /** Prices budget limits only; entries read `rates`. */
    limitRates: RateTable;
    /** When the next installment starts to count, or `Infinity`. */
    nextInstallmentAt: number;
    now: number;
    offsetAt: (instant: number) => number;
    opening: LedgerOpening | null;
    /** `rows` by split part. */
    parts: readonly LedgerRow[];
    rates: ReturnType<typeof rateTableOf>;
    /** The entries, one row each. A spending total reads `spending` instead. */
    rows: readonly LedgerRow[];
    /** The same rows and parts on the days they count: a purchase counted by month has one per installment due. */
    spending: { parts: readonly LedgerRow[]; rows: readonly LedgerRow[] };
    today: string;
    transfers: readonly LedgerTransfer[];
    upcoming: readonly LedgerRow[];
    upcomingParts: readonly LedgerRow[];
}

/** Live and not archived, in the user's order: the accounts that count toward net worth and fill pickers. */
export const openAccounts = (books: Pick<LedgerBooks, "accounts">) =>
    books.accounts
        .filter((row) => row.deletedAt === null && (row.archivedAt ?? null) === null)
        .toSorted(byAccountOrder);

/** The fields that say how a row prints. */
export type PrintedRow = Pick<LedgerRow, "amount" | "currency" | "original" | "unvalued">;

/** What a row prints: the converted amount, or its own in its own currency when no rate converts it. */
export function shownOf(
    ledger: Pick<Ledger, "currency">,
    row: PrintedRow | Pick<LedgerTransfer, "amount" | "sent" | "sentCurrency" | "unvalued">,
    amount = row.amount
) {
    if (!row.unvalued) {
        return { amount, currency: ledger.currency };
    }
    return "sent" in row
        ? { amount: row.sent, currency: row.sentCurrency }
        : { amount: row.original, currency: row.currency };
}

export const startOfDay = (ledger: Pick<Ledger, "offsetAt">, day: string) =>
    dayStart(wallMidnight(day), ledger.offsetAt);

export const endOfDay = (ledger: Pick<Ledger, "offsetAt">, day: string) =>
    dayStart(wallMidnight(day) + DAY_MS, ledger.offsetAt) - 1;

type Entry = LedgerBooks["transactions"][number];
type Unfiled = Omit<LedgerRow, "parentId" | "topId">;

const unfiled = (row: Entry, value: number | null, currency: string, offsetAt: OffsetAt): Unfiled => ({
    accountId: row.accountId ?? null,
    amount: value ?? 0,
    at: row.date,
    categoryId: row.categoryId,
    currency: row.currency ?? currency,
    day: isoDay(row.date, offsetAt(row.date)),
    feeFor: row.feeForId ?? row.transferId ?? null,
    id: row.localId,
    income: row.income,
    installment: null,
    key: row.localId,
    note: row.note,
    original: row.amount,
    unvalued: value === null,
});

// Valuing every entry is the expensive stage, so it reads only what a value depends on.
const valuedEntries = lastBy(
    (
        transactions: LedgerBooks["transactions"],
        rates: RateTable,
        currency: string,
        offsetAt: OffsetAt,
        now: number
    ) => {
        const live = transactions.filter((row) => row.deletedAt === null).toSorted(bySeq);
        const happened = live.filter((row) => row.date <= now);
        const later = live
            .filter((row) => row.date > now && (row.transferId ?? null) === null)
            .toSorted((a, b) => a.date - b.date || a.seq - b.seq);
        const valuesIn = (rows: Entry[]) =>
            rows.every((row) => row.currency === currency)
                ? rows.map((row) => row.amount)
                : valueDatedRowsIn(
                      rows.map((row) => ({ ...row, date: new Date(row.date) })),
                      currency,
                      rates
                  );
        const values = valuesIn(happened);
        const laterValues = valuesIn(later);
        return {
            offsetAt,
            rows: happened.map((row, index) => unfiled(row, values[index] ?? null, currency, offsetAt)),
            upcoming: later.map((row, index) => unfiled(row, laterValues[index] ?? null, currency, offsetAt)),
        };
    }
);

const filedEntries = lastBy(
    (
        valued: ReturnType<typeof valuedEntries>,
        categoryRows: LedgerBooks["categories"],
        transactionSplits: LedgerBooks["transactionSplits"]
    ) => {
        const filed = new Map(categoryRows.filter((row) => row.deletedAt === null).map((row) => [row.localId, row]));
        const categories = new Map<string, LedgerCategory>([
            [UNCATEGORIZED_ID, { color: NEUTRAL_COLOR, id: UNCATEGORIZED_ID, name: UNCATEGORIZED_NAME }],
        ]);
        const categoryFields = (categoryId: string | null) => {
            const category = categoryId ? filed.get(categoryId) : undefined;
            const top = category?.parentId ? filed.get(category.parentId) : category;
            if (top && !categories.has(top.localId)) {
                categories.set(top.localId, {
                    color: top.color ?? NEUTRAL_COLOR,
                    id: top.localId,
                    name: top.name ?? UNCATEGORIZED_NAME,
                });
            }
            return { categoryId, parentId: category?.parentId ?? null, topId: top?.localId ?? UNCATEGORIZED_ID };
        };
        const file = (row: Unfiled): LedgerRow => ({ ...row, ...categoryFields(row.categoryId) });
        const rows = valued.rows.map(file);
        const upcoming = valued.upcoming.map(file);
        const splits = partsByEntry(transactionSplits);
        // Splits weigh the valued amount and the native amount the same way, so each part keeps both.
        const expandParts = (entries: readonly LedgerRow[]): LedgerRow[] =>
            rowsByPart(
                entries.map((row) => ({ ...row, amountUsd: row.original })),
                splits,
                (row) => row.id
            ).map(({ amountUsd, ...row }): LedgerRow => ({
                ...row,
                ...categoryFields(row.categoryId),
                original: amountUsd,
            }));
        const parts = splits.size ? expandParts(rows) : rows;
        const upcomingParts = splits.size ? expandParts(upcoming) : upcoming;
        return { categories, filed, parts, rows, upcoming, upcomingParts };
    }
);

const schedulesByMonth = lastBy(
    (
        accounts: LedgerBooks["accounts"],
        installmentPlans: LedgerBooks["installmentPlans"],
        installments: LedgerBooks["installments"],
        transactions: LedgerBooks["transactions"],
        installmentsByMonth: boolean
    ) => schedulesOf({ accounts, installmentPlans, installments, transactions }, installmentsByMonth)
);

/** One purchase on each date it counts, future ones included. `parts` are its split parts, or the row itself. */
function installmentsOf(
    row: LedgerRow,
    parts: readonly LedgerRow[],
    schedule: PurchaseSchedule,
    currency: string,
    offsetAt: OffsetAt
) {
    const entry = { date: new Date(row.at), id: row.id };
    const counted = countedParts({ ...entry, amount: row.amount }, parts, schedule, currency);
    const own = countedParts(
        { ...entry, amount: row.original },
        parts.map(({ categoryId, original }) => ({ amount: original, categoryId })),
        schedule,
        row.currency
    );
    return counted.map(({ allocations, amount, date, installment, key }, slot) => {
        const at = date.getTime();
        const placed = { at, day: isoDay(at, offsetAt(at)), installment, key };
        return {
            at,
            parts: parts.map((part, index): LedgerRow => ({
                ...part,
                ...placed,
                amount: allocations[index]?.amount ?? 0,
                original: own[slot]?.allocations[index]?.amount ?? 0,
            })),
            row: { ...row, ...placed, amount, original: own[slot]?.amount ?? 0 },
        };
    });
}

/** Entries as {@link wholeValues} counts them, so a purchase has the same cents in every app. */
function countedWhole(
    entries: ReturnType<typeof filedEntries>,
    transactions: LedgerBooks["transactions"],
    schedules: SchedulesByPurchase,
    currency: string,
    rates: RateTable
) {
    const converts = entries.rows.some((row) => schedules.has(row.id) && row.currency !== currency);
    if (!converts || currency === "USD") {
        return new Map<string, number>();
    }
    const stored = new Map(transactions.map((row) => [row.localId, row]));
    const rows = entries.rows.flatMap(({ id }) => {
        const row = stored.get(id);
        return row ? [{ ...row, date: new Date(row.date), id }] : [];
    });
    const values = wholeValues(rows, schedules, currency, rates);
    return new Map(
        rows.flatMap(({ id }, index) => {
            const value = values[index] ?? null;
            return value === null ? [] : [[id, value] as const];
        })
    );
}

const spendingView = lastBy(
    (
        entries: ReturnType<typeof filedEntries>,
        transactions: LedgerBooks["transactions"],
        rates: RateTable,
        schedules: SchedulesByPurchase,
        currency: string,
        offsetAt: OffsetAt,
        now: number
    ) => {
        if (schedules.size === 0) {
            return { nextInstallmentAt: Number.POSITIVE_INFINITY, view: { parts: entries.parts, rows: entries.rows } };
        }
        const partsOfEntry = Map.groupBy(entries.parts, (part) => part.id);
        const values = countedWhole(entries, transactions, schedules, currency, rates);
        const rows: LedgerRow[] = [];
        const parts: LedgerRow[] = [];
        let nextInstallmentAt = Number.POSITIVE_INFINITY;
        for (const entry of entries.rows) {
            const amount = values.get(entry.id) ?? entry.amount;
            const row = amount === entry.amount ? entry : { ...entry, amount };
            const filed = partsOfEntry.get(row.id) ?? [entry];
            const weights = filed.map(({ categoryId, original }) => ({ amount: original, categoryId }));
            const shares = row === entry ? [] : allocationsFor(row, weights);
            const own = row === entry ? filed : filed.map((part, at) => ({ ...part, amount: shares[at]?.amount ?? 0 }));
            const schedule = row.income ? undefined : schedules.get(row.id);
            if (!schedule) {
                rows.push(row);
                parts.push(...own);
                continue;
            }
            for (const counted of installmentsOf(row, own, schedule, currency, offsetAt)) {
                if (counted.at > now) {
                    nextInstallmentAt = Math.min(nextInstallmentAt, counted.at);
                } else {
                    rows.push(counted.row);
                    parts.push(...counted.parts);
                }
            }
        }
        return { nextInstallmentAt, view: { parts, rows } };
    }
);

const expensesFiled = lastBy((parts: readonly LedgerRow[], offsetAt: OffsetAt) => {
    const expensesByCategory = new Map<string, Expense[]>();
    for (const row of parts) {
        if (row.income) {
            continue;
        }
        const expense: Expense = {
            amount: row.amount,
            categoryId: row.categoryId,
            date: wall(row.at, offsetAt(row.at)),
            day: row.day,
            id: row.id,
            parentId: row.parentId,
            unvalued: row.unvalued,
        };
        for (const id of new Set([row.categoryId, row.parentId])) {
            if (id !== null) {
                const same = expensesByCategory.get(id);
                if (same) {
                    same.push(expense);
                } else {
                    expensesByCategory.set(id, [expense]);
                }
            }
        }
    }
    return expensesByCategory;
});

const budgetedCategories = lastBy((entries: ReturnType<typeof filedEntries>, budgets: LedgerBooks["budgets"]) => {
    const { filed } = entries;
    // A copy, so the entries stage keeps its own map when only budgets change.
    const categories = new Map(entries.categories);
    const budgetTargets = new Map<string, BudgetTarget>();
    for (const budget of budgets) {
        const row = budget.deletedAt === null && budget.categoryId !== null ? filed.get(budget.categoryId) : undefined;
        if (!row) {
            continue;
        }
        const parent = row.parentId === null ? undefined : filed.get(row.parentId);
        const top = parent ?? row;
        const topCategory = {
            color: top.color ?? NEUTRAL_COLOR,
            id: top.localId,
            name: top.name ?? UNCATEGORIZED_NAME,
        };
        const orphaned = row.parentId !== null && !parent;
        if (!orphaned && !categories.has(top.localId)) {
            categories.set(top.localId, topCategory);
        }
        budgetTargets.set(row.localId, {
            color: row.color ?? topCategory.color,
            id: row.localId,
            name: row.name ?? UNCATEGORIZED_NAME,
            topId: orphaned ? UNCATEGORIZED_ID : top.localId,
        });
    }
    return { budgetTargets, categories };
});

const movedTransfers = lastBy(
    (transfers: LedgerBooks["transfers"], rates: RateTable, currency: string, offsetAt: OffsetAt, now: number) => {
        const moved = transfers.filter((row) => row.deletedAt === null && row.date <= now).toSorted(bySeq);
        const movedValues = valueDatedRowsIn(
            moved.map((row) => ({
                amount: row.fromAmount,
                amountUsd: row.fromAmountUsd,
                currency: row.fromCurrency,
                date: new Date(row.date),
            })),
            currency,
            rates
        );
        return moved.map((row, index): LedgerTransfer => ({
            amount: movedValues[index] ?? 0,
            arrived: row.toAmount,
            arrivedCurrency: row.toCurrency,
            at: row.date,
            day: isoDay(row.date, offsetAt(row.date)),
            fromId: row.fromAccountId,
            id: row.localId,
            sent: row.fromAmount,
            sentCurrency: row.fromCurrency,
            toId: row.toAccountId,
            unvalued: (movedValues[index] ?? null) === null,
        }));
    }
);

const accountsById = lastBy(
    (accounts: LedgerBooks["accounts"]) =>
        new Map(accounts.map((row) => [row.localId, { currency: row.currency, name: row.name }]))
);

/** Each stage is cached by the collections it reads, so a write recomputes only the stages that read its table. */
export function prepareLedger(books: LedgerBooks, now: number, opening: LedgerOpening | null = null): Ledger {
    const settings = settingsOf(books.appMeta);
    const { currency } = settings;
    const offsetAt = zoneOf(settings.timeZone, books.transactions, now);
    const rates = rateTableOf(books.exchangeRates);
    const entries = filedEntries(
        valuedEntries(books.transactions, rates, currency, offsetAt, now),
        books.categories,
        books.transactionSplits
    );
    const { budgetTargets, categories } = budgetedCategories(entries, books.budgets);
    const schedules = schedulesByMonth(
        books.accounts,
        books.installmentPlans,
        books.installments,
        books.transactions,
        settings.installmentsByMonth
    );
    const { nextInstallmentAt, view: spending } = spendingView(
        entries,
        books.transactions,
        rates,
        schedules,
        currency,
        offsetAt,
        now
    );
    return {
        accounts: accountsById(books.accounts),
        books,
        budgetTargets,
        categories,
        currency,
        expensesByCategory: expensesFiled(spending.parts, offsetAt),
        firstDayOfMonth: settings.firstDayOfMonth,
        firstWeekday: settings.firstWeekday,
        limitRates: limitRatesOf(books),
        nextInstallmentAt,
        now,
        offsetAt,
        opening,
        parts: entries.parts,
        rates,
        rows: entries.rows,
        spending,
        today: isoDay(now, offsetAt(now)),
        transfers: movedTransfers(books.transfers, rates, currency, offsetAt, now),
        upcoming: entries.upcoming,
        upcomingParts: entries.upcomingParts,
    };
}

export function reviewIdsOf(ledger: Pick<Ledger, "books" | "now">) {
    const ids = new Set<string>();
    for (const row of ledger.books.transactions) {
        if (row.unreviewed && row.deletedAt === null && row.date <= ledger.now && !row.feeForId && !row.transferId) {
            ids.add(row.localId);
        }
    }
    return ids;
}

/** Questions with no entry to open. One about an entry that has not synced yet also counts. */
export function heldQuestions<Question extends { entryId: string | null }>(
    questions: readonly Question[],
    ledger: Pick<Ledger, "books">
) {
    const live = new Set(
        ledger.books.transactions.flatMap(({ deletedAt, localId }) => (deletedAt === null ? [localId] : []))
    );
    return questions.filter(({ entryId }) => entryId === null || !live.has(entryId));
}

export interface Scope {
    accounts: readonly string[];
}

export const inScope = (scope: Scope) => {
    const chosen = new Set(scope.accounts);
    return (row: LedgerRow) => chosen.size === 0 || (row.accountId !== null && chosen.has(row.accountId));
};

/** The entries the totals of these days leave out, for want of an exchange rate. */
export const leftOutBetween = (
    ledger: Pick<Ledger, "spending">,
    scope: Scope,
    ...periods: readonly { from: string; to: string }[]
) => {
    const wanted = inScope(scope);
    const missing = ledger.spending.rows.filter(
        (row) => row.unvalued && periods.some(({ from, to }) => row.day >= from && row.day <= to) && wanted(row)
    );
    return [...new Set(missing.map((row) => row.id))];
};

const scopedMemo = new WeakMap<readonly LedgerRow[], Map<string, readonly LedgerRow[]>>();

function scoped(all: readonly LedgerRow[], scope: Scope, income: boolean): readonly LedgerRow[] {
    const memo = scopedMemo.get(all) ?? new Map<string, readonly LedgerRow[]>();
    scopedMemo.set(all, memo);
    const key = `${income}|${scope.accounts.join(",")}`;
    const kept = memo.get(key);
    if (kept) {
        return kept;
    }
    const wanted = inScope(scope);
    const rows = all.filter((row) => row.income === income && wanted(row));
    memo.set(key, rows);
    return rows;
}

export const rowsOf = (ledger: Pick<Ledger, "spending">, scope: Scope, income: boolean) =>
    scoped(ledger.spending.rows, scope, income);

export const rowsBetween = (ledger: Ledger, scope: Scope, from: string, to: string, income: boolean) =>
    rowsOf(ledger, scope, income).filter((row) => row.day >= from && row.day <= to);

/** One row per split part, so only the figures that group by a category may read it. */
export const partsOf = (ledger: Pick<Ledger, "spending">, scope: Scope, income: boolean) =>
    scoped(ledger.spending.parts, scope, income);

export const partsBetween = (ledger: Ledger, scope: Scope, from: string, to: string, income: boolean) =>
    partsOf(ledger, scope, income).filter((row) => row.day >= from && row.day <= to);

/** One row per entry or installment in a category, so a list or a count adds up to the category's figure. */
export function foldParts(rows: readonly LedgerRow[]): LedgerRow[] {
    const kept = new Map<string, LedgerRow>();
    for (const row of rows) {
        const same = kept.get(row.key);
        if (same === undefined) {
            kept.set(row.key, row);
        } else {
            kept.set(row.key, { ...same, amount: same.amount + row.amount, original: same.original + row.original });
        }
    }
    return [...kept.values()];
}

export const round = (ledger: Pick<Ledger, "currency">, value: number) =>
    roundMoney(value, decimalsFor(ledger.currency));

export const total = (ledger: Pick<Ledger, "currency">, rows: readonly Pick<LedgerRow, "amount">[]) =>
    round(
        ledger,
        rows.reduce((sum, row) => sum + row.amount, 0)
    );

/** The same ledger with spending on each entry's own day, for screens that list and total purchases whole. */
export const entriesOnly = (ledger: Ledger): Ledger => ({
    ...ledger,
    spending: { parts: ledger.parts, rows: ledger.rows },
});

export function periodTotal(ledger: Ledger, scope: Scope, period: Period, income: boolean) {
    const history = ledger.opening?.history;
    const accounts = new Set(scope.accounts);
    const rows = rowsBetween(ledger, scope, period.from, period.to, income);
    if (!history) {
        return total(ledger, rows);
    }
    const from = startOfDay(ledger, period.from);
    const to = endOfDay(ledger, period.to);
    const past = history.flows.filter(
        (flow) =>
            flow.first >= from &&
            flow.last <= to &&
            (!accounts.size || (flow.accountId !== null && accounts.has(flow.accountId)))
    );
    // History pages can enter the collections before the opening is retired.
    const recent = rows.reduce((sum, row) => (row.at >= history.until ? sum + row.amount : sum), 0);
    return round(
        ledger,
        past.reduce((sum, flow) => sum + (income ? flow.income : flow.spent), recent)
    );
}
