import { useAtomMount } from "@effect/atom-react/Hooks";
import { categoryBudgetFigures, overallBudgetFigures } from "@outlayr/money/budget-figures";
import { carryWindows } from "@outlayr/money/budget-rollover";
import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { advanceBudgetWindow, periodsBackTo, shiftWindow, windowEndMs } from "@outlayr/money/budget-window";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { utcDateString } from "@outlayr/money/dates";
import { countedContributions, readStart } from "@outlayr/money/installments-by-month";
import { limitQuotes, sumValuedIn } from "@outlayr/money/valuation";
import type { RateTable } from "@outlayr/money/valuation";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lte, or } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import { getCalendars } from "expo-localization";

import { useLedgerZone } from "@/data/ledger-zone";
import type { Database } from "@/db/client";
import { budgets, mainBudget, transactionSplits, transactions, transfers } from "@/db/schema";
import { buildBurndown } from "@/domain/budget-burndown";
import type { Burndown } from "@/domain/budget-burndown";
import { asCounted } from "@/domain/counted-row";
import { translateNow } from "@/i18n/runtime";
import { overBudgetMomentKey, useSeenOverBudgetMoments } from "@/lib/over-budget-moment";
import { appRuntime } from "@/lib/runtime";

import { useGlobalCurrency, useMeta } from "./app-meta";
import { expenseContributionQuery } from "./budget-spent";
import { budgetsRepo, nextBudgetStart, trimmedBudgetName } from "./budgets-core";
import { useCategoryMeta } from "./categories";
import type { CategoryMetaRow } from "./categories";
import { cutInstallmentRows } from "./installment-rows";
import type { InstallmentRow } from "./installment-rows";
import { useSchedules } from "./installment-schedules";
import { useLiveQuery } from "./live-query";
import { useParts } from "./splits";
import { partInScope } from "./splits-core";
import { useDecoratedRows } from "./transactions";
import { lentInTransfers, unsentInOutbox } from "./transactions-core";
import { usePendingDeletes } from "./use-deferred-delete";
import { useValuation, useValuationIn } from "./use-valuation";

export { type BudgetSeverity, compareBudgetSeverity } from "@/domain/budget-severity";

export type Budget = typeof budgets.$inferSelect;

interface StartAdvance {
    readonly id: string;
    readonly kind: "budget" | "main";
}

const startAdvancesAtom = Atom.family((db: Database) =>
    Atom.family((advances: readonly StartAdvance[]) =>
        appRuntime
            .atom(
                // Keyed without the clock, so a pending advance runs once rather than on every tick.
                DateTime.nowAsDate.pipe(
                    Effect.flatMap((now) =>
                        Effect.all(
                            advances.map(({ id, kind }) =>
                                budgetsRepo.advanceStart(db, kind, id, now, getCalendars()[0]?.timeZone)
                            ),
                            { concurrency: "unbounded", discard: true }
                        )
                    ),
                    Effect.catch((error) => Effect.logWarning(error.message, error)),
                    Effect.uninterruptible
                )
            )
            .pipe(Atom.withLabel("budgets:advance-starts"))
    )
);

function pendingAdvances(
    kind: StartAdvance["kind"],
    rows: readonly Pick<Budget, "dateCreated" | "id" | "startDate" | "type">[],
    now: Date,
    healDrift: boolean,
    zone: LedgerZone
): StartAdvance[] {
    const advances: StartAdvance[] = [];
    for (const row of rows) {
        if (nextBudgetStart(row, now, healDrift, zone)) {
            advances.push({ id: row.id, kind });
        }
    }
    return advances;
}

// A named zone can test its own skipped midnights even while this device is abroad.
function useHealsDrift(db: Database, zone: LedgerZone): boolean {
    const mirrored = useMeta(zone.timeZone === null ? db : null, "timeZone");
    return zone.timeZone !== null || mirrored === getCalendars()[0]?.timeZone;
}

export interface CategoryBudgetView {
    amount: number;
    anchor: Date;
    /** Signed: unspent allowance inherited, or an overspend still being paid off. */
    carry: number;
    categoryId: string | null;
    color: string;
    currency: string | null;
    customName: string | null;
    emoji: string | null;
    /** False when a rate is missing: spending is left out, or the limit reads 0 because it could not convert. */
    exact: boolean;
    icon: string | null;
    id: string;
    leftover: number;
    limit: number;
    name: string;
    overBudget: boolean;
    rollover: boolean;
    spent: number;
    /** The limit as saved, in `currency`, for showing when no rate converts it. */
    storedLimit: number;
    type: number;
    window: BudgetWindow;
}

export interface MainBudgetView {
    amount: number;
    anchor: Date;
    carry: number;
    currency: string | null;
    customName: string | null;
    /** False when a rate is missing: spending is left out, or the limit reads 0 because it could not convert. */
    exact: boolean;
    id: string;
    leftover: number;
    limit: number;
    name: string;
    overBudget: boolean;
    periodsBack: number;
    rollover: boolean;
    spent: number;
    /** The limit as saved, in `currency`, for showing when no rate converts it. */
    storedLimit: number;
    type: number;
    window: BudgetWindow;
}

export function earliestDate(rows: readonly { date: Date }[]): Date | null {
    let earliest: Date | null = null;
    for (const row of rows) {
        if (earliest === null || row.date.getTime() < earliest.getTime()) {
            earliest = row.date;
        }
    }
    return earliest;
}

export function expenseContributionsFrom(
    rows: Parameters<typeof countedContributions>[0],
    window: Parameters<typeof countedContributions>[1],
    books: Parameters<typeof countedContributions>[2],
    categoryMeta: ReadonlyMap<string, { parentId: string | null }>,
    displayCurrency: string,
    rates: RateTable
): ExpenseContribution[] {
    return countedContributions(
        rows,
        window,
        books,
        (categoryId) => (categoryId ? (categoryMeta.get(categoryId)?.parentId ?? null) : null),
        displayCurrency,
        rates
    );
}

// `useLiveQuery` registers a listener per call: call this once per screen and thread the result down, or one insert
// re-runs the same full scan N times.
export function useExpenseContributions(
    db: Database,
    nowMs: number,
    sinceMs: number | null = null
): ExpenseContribution[] {
    const pending = usePendingDeletes();
    const categoryMeta = useCategoryMeta(db);
    const parts = useParts(db, categoryMeta);
    const schedules = useSchedules(db);
    const now = new Date(nowMs);
    const since = sinceMs === null ? null : new Date(sinceMs);
    const from = since && readStart(since, schedules);
    const data = useLiveQuery(
        transactions,
        () => expenseContributionQuery(db, now, from, pending),
        [nowMs, from?.getTime() ?? null, pending],
        nowMs
    );

    const valuation = useValuation(db);

    return expenseContributionsFrom(
        data,
        { now, since },
        { parts, schedules },
        categoryMeta,
        valuation.displayCurrency,
        valuation.rates
    );
}

function categoryBudgetView(
    row: Budget,
    figures: ReturnType<typeof categoryBudgetFigures>,
    meta?: CategoryMetaRow
): CategoryBudgetView {
    return {
        ...figures,
        anchor: row.startDate ?? figures.window.start,
        categoryId: row.categoryId,
        color: meta?.color ?? "#767676",
        currency: row.currency,
        customName: trimmedBudgetName(row.name),
        emoji: meta?.emoji ?? null,
        icon: meta?.icon ?? null,
        id: row.id,
        name: trimmedBudgetName(row.name) ?? meta?.name ?? "Budget",
        rollover: row.rollover,
        storedLimit: row.amount,
        type: row.type,
    };
}

// Null means no budget is set, never "not read yet": the read runs in render. Only the current window is written
// back: browsing a closed one must not move the anchor the budget runs on.
export function useMainBudget(
    db: Database,
    nowMs: number,
    contributions: readonly ExpenseContribution[],
    periodOffset = 0
): MainBudgetView | null {
    const data = useLiveQuery(mainBudget, () =>
        db.select().from(mainBudget).where(isNull(mainBudget.deletedAt)).limit(1)
    );
    const row = data[0] ?? null;
    const { displayCurrency, rates } = useValuationIn(db, useGlobalCurrency(db), limitQuotes(data));

    const zone = useLedgerZone(db);
    const healsDrift = useHealsDrift(db, zone);
    useAtomMount(startAdvancesAtom(db)(pendingAdvances("main", row ? [row] : [], new Date(nowMs), healsDrift, zone)));

    if (!row) {
        return null;
    }
    const now = new Date(nowMs);
    const current = advanceBudgetWindow(row.startDate ?? now, row.type, now, zone);
    const figures = overallBudgetFigures(row, contributions, { displayCurrency, now, periodOffset, rates, zone });
    return {
        ...figures,
        anchor: row.startDate ?? figures.window.start,
        currency: row.currency,
        customName: trimmedBudgetName(row.name),
        id: row.id,
        name: trimmedBudgetName(row.name) ?? translateNow("budgets.scope.everything"),
        periodsBack: periodsBackTo(current.start, row.type, earliestDate(contributions), zone),
        rollover: row.rollover,
        storedLimit: row.amount,
        type: row.type,
    };
}

export function burndownOf(
    contributions: readonly ExpenseContribution[],
    nowMs: number,
    budget: { amount: number; window: BudgetWindow } | null,
    categoryId: string | null = null
): Burndown | null {
    if (!budget) {
        return null;
    }
    return buildBurndown(contributions, {
        categoryId,
        limit: budget.amount,
        now: new Date(nowMs),
        window: budget.window,
    });
}

export function burndownsOf(
    contributions: readonly ExpenseContribution[],
    nowMs: number,
    budgetList: readonly CategoryBudgetView[]
): Map<string, Burndown> {
    const now = new Date(nowMs);
    const series = new Map<string, Burndown>();
    for (const budget of budgetList) {
        series.set(
            budget.id,
            buildBurndown(contributions, {
                categoryId: budget.categoryId,
                limit: budget.amount,
                now,
                window: budget.window,
            })
        );
    }
    return series;
}

export function useCategoryBudgetCount(db: Database): number {
    return useLiveQuery(budgets, () => db.select({ id: budgets.id }).from(budgets).where(isNull(budgets.deletedAt)))
        .length;
}

/** Reads no row before {@link overBudgetReadStart}. */
export function usePerCategoryBudgets(
    db: Database,
    nowMs: number,
    contributions: readonly ExpenseContribution[]
): CategoryBudgetView[] {
    const rows = useLiveQuery(budgets, () =>
        db
            .select(getTableColumns(budgets))
            .from(budgets)
            .where(isNull(budgets.deletedAt))
            .orderBy(asc(budgets.dateCreated))
    );
    const categoryMeta = useCategoryMeta(db);
    const { displayCurrency, rates } = useValuationIn(db, useGlobalCurrency(db), limitQuotes(rows));

    const zone = useLedgerZone(db);
    const healsDrift = useHealsDrift(db, zone);
    useAtomMount(startAdvancesAtom(db)(pendingAdvances("budget", rows, new Date(nowMs), healsDrift, zone)));

    const now = new Date(nowMs);
    return rows.map((row) => {
        const figures = categoryBudgetFigures(row, contributions, { displayCurrency, now, rates, zone });
        const meta = row.categoryId ? categoryMeta.get(row.categoryId) : undefined;
        return categoryBudgetView(row, figures, meta);
    });
}

// Moved back to its UTC midnight: valuation converts a currency's rows a UTC day at a time, and a row's value depends
// on that day's earlier rows.
export function overBudgetReadStart(rows: readonly Budget[], now: Date, zone = DEVICE_ZONE): number | null {
    let earliest: number | null = null;
    for (const row of rows) {
        if (!row.categoryId) {
            continue;
        }
        const from = budgetReadStart(row, now, zone);
        earliest = earliest === null ? from : Math.min(earliest, from);
    }
    return earliest === null ? null : Date.parse(utcDateString(earliest));
}

/** The current window's start, or the oldest window a rollover carries from. */
export function budgetReadStart(
    row: Pick<Budget, "dateCreated" | "rollover" | "startDate" | "type">,
    now: Date,
    zone: LedgerZone
): number {
    const window = advanceBudgetWindow(row.startDate ?? now, row.type, now, zone);
    const carried = row.rollover
        ? carryWindows({ anchor: row.dateCreated ?? window.start, current: window, type: row.type }).windows.at(-1)
        : undefined;
    return (carried ?? window).start.getTime();
}

/** The overall budget with only the expenses its current window and carry read, for screens that show just that. */
export function useCurrentMainBudget(db: Database, nowMs: number, enabled = true): MainBudgetView | null {
    const rows = useLiveQuery(mainBudget, () =>
        db.select().from(mainBudget).where(isNull(mainBudget.deletedAt)).limit(1)
    );
    const [row] = rows;
    const zone = useLedgerZone(db);
    const sinceMs = row && enabled ? Date.parse(utcDateString(budgetReadStart(row, new Date(nowMs), zone))) : nowMs + 1;
    const contributions = useExpenseContributions(db, nowMs, sinceMs);
    return useMainBudget(db, nowMs, contributions);
}

export function useOverBudgetCount(db: Database, nowMs: number): number {
    const seen = useSeenOverBudgetMoments();
    const rows = useLiveQuery(budgets, () =>
        db.select(getTableColumns(budgets)).from(budgets).where(isNull(budgets.deletedAt))
    );
    const zone = useLedgerZone(db);
    const sinceMs = overBudgetReadStart(rows, new Date(nowMs), zone) ?? nowMs + 1;
    const contributions = useExpenseContributions(db, nowMs, sinceMs);
    const perCategory = usePerCategoryBudgets(db, nowMs, contributions);
    if (seen === null) {
        return 0;
    }
    return perCategory.filter(
        (budget) => budget.overBudget && !seen.includes(overBudgetMomentKey(budget.id, budget.window.start))
    ).length;
}

export interface CategoryBudgetDetail {
    budget: CategoryBudgetView | null;
    contributions: readonly ExpenseContribution[];
    periodsBack: number;
    transactions: InstallmentRow[];
}

export function useCategoryBudget(db: Database, id: string, nowMs: number, periodOffset = 0): CategoryBudgetDetail {
    const data = useLiveQuery(
        budgets,
        () =>
            db
                .select(getTableColumns(budgets))
                .from(budgets)
                .where(and(eq(budgets.id, id), isNull(budgets.deletedAt)))
                .limit(1),
        [id]
    );
    const row = data[0] ?? null;
    const categoryMeta = useCategoryMeta(db);
    const { displayCurrency, rates } = useValuationIn(db, useGlobalCurrency(db), limitQuotes(data));

    const zone = useLedgerZone(db);
    const healsDrift = useHealsDrift(db, zone);
    useAtomMount(startAdvancesAtom(db)(pendingAdvances("budget", row ? [row] : [], new Date(nowMs), healsDrift, zone)));

    const { current, window, windowEnd } = viewedWindows(row, nowMs, periodOffset, zone);
    const windowTransactions = useBudgetContributions(
        db,
        row?.categoryId ?? null,
        window ? window.start : null,
        windowEnd
    );

    const earliest = useEarliestContribution(db, row?.categoryId ?? null);
    // The same read the list uses, so the list and its detail can't disagree on what a window inherited.
    const contributions = useExpenseContributions(db, nowMs);

    let budget: CategoryBudgetView | null = null;
    if (row && window) {
        const figures = categoryBudgetFigures(row, contributions, {
            displayCurrency,
            now: new Date(nowMs),
            periodOffset,
            zone,
            rates,
            spent: sumValuedIn(
                windowTransactions.map((each) => asCounted(each, displayCurrency)),
                displayCurrency,
                rates
            ),
        });
        const meta = row.categoryId ? categoryMeta.get(row.categoryId) : undefined;
        budget = categoryBudgetView(row, figures, meta);
    }

    const periodsBack = current && row ? periodsBackTo(current.start, row.type, earliest, zone) : 0;

    return { budget, contributions, periodsBack, transactions: windowTransactions };
}

function viewedWindows(row: Budget | null, nowMs: number, periodOffset: number, zone: LedgerZone) {
    const now = new Date(nowMs);
    const current = row ? advanceBudgetWindow(row.startDate ?? now, row.type, now, zone) : null;
    const window = current && row ? shiftWindow(current.start, row.type, periodOffset, zone) : null;
    return { current, window, windowEnd: window ? windowEndMs(window, nowMs) : nowMs };
}

// A sorted fetch's first row, not `min()`: the aggregate comes back as a raw column the driver doesn't map to a Date.
function useEarliestContribution(db: Database, categoryId: string | null): Date | null {
    const categoryMeta = useCategoryMeta(db);

    const contributingIds = contributingCategoryIds(categoryId, categoryMeta);
    const contributingKey = contributingIds?.join(",") ?? "";

    const rows = useLiveQuery(
        [transactions, transactionSplits],
        () =>
            db
                .select({ date: transactions.date })
                .from(transactions)
                .where(
                    and(
                        eq(transactions.income, false),
                        isNull(transactions.deletedAt),
                        contributingIds
                            ? or(inArray(transactions.categoryId, contributingIds), partInScope(db, contributingIds))
                            : undefined
                    )
                )
                .orderBy(asc(transactions.date))
                .limit(1),
        [contributingKey]
    );

    return rows[0]?.date ?? null;
}

function contributingCategoryIds(
    categoryId: string | null,
    categoryMeta: ReadonlyMap<string, { parentId: string | null }>
): string[] | null {
    if (!categoryId) {
        return null;
    }
    const ids = [categoryId];
    for (const [id, meta] of categoryMeta) {
        if (meta.parentId === categoryId) {
            ids.push(id);
        }
    }
    return ids;
}

// Children are resolved in JS and matched with `inArray`, not joined: a join on `categories.parentId` makes the row
// set depend on a table the subscription doesn't watch, so re-parenting a subcategory silently goes stale.
export function useBudgetContributions(
    db: Database,
    categoryId: string | null,
    start: Date | null,
    endMs: number
): InstallmentRow[] {
    const schedules = useSchedules(db);
    const { displayCurrency, rates } = useValuation(db);
    const startMs = start ? start.getTime() : endMs + 1;
    const from = start ? readStart(start, schedules) : null;
    const fromMs = from ? from.getTime() : startMs;
    const categoryMeta = useCategoryMeta(db);

    const contributingIds = contributingCategoryIds(categoryId, categoryMeta);

    const contributingKey = contributingIds?.join(",") ?? "";

    const parts = useParts(db, categoryMeta);

    const data = useLiveQuery(
        [transactions, transactionSplits, transfers],
        () =>
            db
                .select({
                    ...getTableColumns(transactions),
                    lent: lentInTransfers(transactions.id),
                    unsent: unsentInOutbox("transactions", transactions.id),
                })
                .from(transactions)
                .where(
                    and(
                        eq(transactions.income, false),
                        isNull(transactions.deletedAt),
                        gte(transactions.date, new Date(fromMs)),
                        lte(transactions.date, new Date(endMs)),
                        contributingIds
                            ? or(inArray(transactions.categoryId, contributingIds), partInScope(db, contributingIds))
                            : undefined
                    )
                )
                .orderBy(desc(transactions.date), asc(transactions.feeForId)),
        [contributingKey, fromMs, endMs]
    );

    return useDecoratedRows(
        db,
        cutInstallmentRows(
            data,
            { categoryIds: contributingIds, parts, schedules },
            { endInclusive: true, endMs, startMs },
            displayCurrency,
            rates
        )
    );
}
