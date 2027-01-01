import { categoryBudgetFigures, overallBudgetFigures } from "@outlayr/money/budget-figures";
import { advanceBudgetWindow } from "@outlayr/money/budget-window";
import { utcDateString } from "@outlayr/money/dates";
import { isExact, limitQuotes } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { and, asc, desc, isNull, lte } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Meta } from "@/data/app-meta-core";
import type { SpendDb } from "@/data/budget-spent";
import { OVERALL_BUDGET_ID, trimmedBudgetName } from "@/data/budgets-core";
import { loadContributionLedger } from "@/data/insights-contributions";
import { writeIdsByTransaction } from "@/data/pending-writes-core";
import { loadValuation, loadValuationIn } from "@/data/valuation-source";
import type { Valuation } from "@/data/valuation-source";
import {
    budgets as budgetsTable,
    categories as categoriesTable,
    mainBudget as mainBudgetTable,
    transactions as transactionsTable,
} from "@/db/schema";
import { budgetPeriodPhrase, unpricedLimit } from "@/domain/budget-math";
import { compareBudgetSeverity } from "@/domain/budget-severity";
import { dayOfMonth, formatDateHeader, formatDayHeader, formatUpcomingDate, weekdayInitial } from "@/domain/dates";
import { entryTitle } from "@/domain/entry-title";
import { aggregateInsightsWindows, windowEnd, windowLabel, windowStart } from "@/domain/insights";
import type { InsightsCalendar, InsightsContribution, InsightsPeriod, WindowTotals } from "@/domain/insights";
import { formatAmount } from "@/domain/money";
import type { TranslationKey } from "@/i18n/catalog";
import type { Language } from "@/i18n/languages";
import { runtimeLanguage, translateIn, translateNow } from "@/i18n/runtime";
import { DEEP_LINKS } from "@/lib/deep-links";

import { WIDGET_PALETTE } from "./palette";
import { NO_BUDGET } from "./placeholders";

/** The home screen's appearance is only known inside the layout, so it gets both sides. */
interface WidgetSnapshot {
    chrome: typeof WIDGET_PALETTE;
}

/** What a large widget holds at the Log's row rhythm; medium takes the first 3. */
const LEDGER_LIMIT = 8;
const SLICE_LIMIT = 4;
const WEEK_DAYS = 7;

type BudgetSelection = "auto" | "overall" | "worst";

export interface BudgetConfiguration {
    budget: BudgetSelection;
}

export interface BudgetViewProps {
    /** In [0, 1]: the pace marker. */
    elapsedFraction: number;
    /** Epoch ms when every figure goes stale: the next timeline entry is scheduled here. */
    endsAt: number;
    /** Without the name, "$189 LEFT" reads as the whole month when it is only Groceries. */
    isOverall: boolean;
    limit: string;
    name: string;
    over: boolean;
    percent: string;
    periodLabel: string;
    present: boolean;
    rangeLabel: string;
    remaining: string;
    /** The sign is in the word, never a minus. */
    remainingCaption: string;
    /** Cents always off: "$1,873.59" overflows a small widget's column. */
    spent: string;
    /** Null when no rate converts the limit: no share of it is known. */
    spentFraction: number | null;
    url: string;
}

/** The body cannot query, so every selectable view ships; `auto` must match the unconfigured tile. */
export interface BudgetWidgetProps extends WidgetSnapshot {
    views: Record<BudgetSelection, BudgetViewProps>;
}

export interface LedgerEntryProps {
    /** Unsigned; `income` decides the colour and the sign glyph. */
    amount: string;
    color: string;
    day: string;
    /** Empty, not null: the layout branches on truthiness. */
    emoji: string;
    id: string;
    income: boolean;
    note: string;
}

export interface WatchEntryProps extends LedgerEntryProps {
    at: number;
    category: string;
    date: string;
    rootCategoryId: string | null;
    writeId: string | null;
}

export type LedgerHeaderPeriod = "today" | InsightsPeriod;
export type LedgerHeaderMeasure = "spent" | "income" | "net";

interface LedgerHeaderProps {
    amount: string;
    label: string;
    positive: boolean;
}

export interface LedgerConfiguration {
    measure: LedgerHeaderMeasure;
    period: LedgerHeaderPeriod;
}

export interface LedgerWidgetProps extends WidgetSnapshot {
    entries: LedgerEntryProps[];
    /** Precomputed: the widget has no database to answer a choice with. */
    headers: Record<LedgerHeaderPeriod, Record<LedgerHeaderMeasure, LedgerHeaderProps>>;
    url: string;
}

/** `"app"` follows the app's own `insightsTimeFrame`; the rest pin the tile. */
type InsightsSelection = "app" | InsightsPeriod;

export interface InsightsConfiguration {
    period: InsightsSelection;
}

export interface InsightsViewProps {
    /** Oldest first: spend per bucket. */
    bars: { x: string; y: number }[];
    income: string;
    net: string;
    netPositive: boolean;
    periodLabel: string;
    rangeLabel: string;
    slices: { name: string; color: string; amount: string; fraction: number }[];
    spent: string;
    url: string;
}

export interface InsightsWidgetProps extends WidgetSnapshot {
    /** What an unconfigured tile shows. */
    defaultPeriod: InsightsPeriod;
    windows: Record<InsightsPeriod, InsightsViewProps>;
}

export interface LogWidgetProps extends WidgetSnapshot {
    todayCount: number;
    todayLabel: string;
    todaySpent: string;
    url: string;
}

/** For `CheckBudgetIntent`, which resolves a spoken name against every budget. */
interface IntentBudgetProps {
    id: string;
    limit: string;
    name: string;
    percent: string;
    periodLabel: string;
    remaining: string;
    remainingCaption: string;
    spent: string;
}

export interface CategoryProps {
    color: string;
    emoji: string;
    id: string;
    income: boolean;
    name: string;
}

export interface WeekProps {
    average: string;
    days: { label: string; value: number }[];
}

export interface WidgetProps {
    Budget: BudgetWidgetProps;
    categories: CategoryProps[];
    currency: string;
    Insights: InsightsWidgetProps;
    intentBudgets: IntentBudgetProps[];
    Ledger: LedgerWidgetProps;
    Log: LogWidgetProps;
    showCents: boolean;
    watchEntries: WatchEntryProps[];
    week: WeekProps;
    zeroSpent: string;
}

// Keyed by the stored insights period setting, which is a plain number.
const PERIODS = new Map<number, InsightsPeriod>([
    [1, "week"],
    [2, "month"],
    [3, "year"],
]);

export const PERIOD_EYEBROW = {
    month: "insights.quiet.thisMonth",
    week: "insights.quiet.thisWeek",
    year: "insights.quiet.thisYear",
} satisfies Readonly<Record<InsightsPeriod, TranslationKey>>;

/** Whether any row in `[start, end)` matching `income` (all rows when unset) has no rate. */
export function leavesUnvalued(
    rows: readonly { date: Date; income: boolean; unvalued?: boolean }[],
    start: Date,
    end: Date,
    income?: boolean
): boolean {
    const startMs = start.getTime();
    const endMs = end.getTime();
    return rows.some(
        (row) =>
            row.unvalued === true &&
            row.date.getTime() >= startMs &&
            row.date.getTime() < endMs &&
            (income === undefined || row.income === income)
    );
}

export function approximateAmount(text: string, exact: boolean, currency: string): string {
    return exact ? text : `${text} ${currency}?`;
}

/** `end` is exclusive, so step back a millisecond. */
function rangeLabel(start: Date, end: Date, zone: LedgerZone): string {
    const { parts } = zonedCalendar(zone);
    const last = new Date(end.getTime() - 1);
    if (parts(start.getTime()).month === parts(last.getTime()).month) {
        return `${dayOfMonth(start, undefined, zone)} – ${formatUpcomingDate(last, undefined, zone)}`;
    }
    return `${formatUpcomingDate(start, undefined, zone)} – ${formatUpcomingDate(last, undefined, zone)}`;
}

function clamp01(value: number): number {
    if (!Number.isFinite(value) || value < 0) {
        return 0;
    }
    return Math.min(1, value);
}

export class WidgetPropsError extends Schema.TaggedError<WidgetPropsError>()("WidgetPropsError", {
    cause: Schema.Defect(),
    read: Schema.Literals(["budgets", "categories", "entries"]),
}) {
    override get message(): string {
        return `Reading the widget ${this.read} failed`;
    }
}

const attempt = <A>(read: typeof WidgetPropsError.Type.read, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new WidgetPropsError({ cause, read }), try: run });

type Contribution = InsightsContribution & { id: string };
interface CategoryRow {
    color: string | null;
    emoji: string | null;
    icon: string | null;
    id: string;
    income: boolean;
    name: string | null;
    parentId: string | null;
    sortOrder: number;
}

const loadSettings = Effect.fn("Widgets.loadSettings")(function* loadSettings(db: SpendDb, zone: LedgerZone) {
    const [currency, showCents, firstWeekday, firstDayOfMonth, period, use24HourClock] = yield* Effect.all(
        [
            Meta.get(db, "currency"),
            Meta.get(db, "showCents"),
            Meta.get(db, "firstWeekday"),
            Meta.get(db, "firstDayOfMonth"),
            Meta.get(db, "insightsTimeFrame"),
            Meta.get(db, "use24HourClock"),
        ],
        { concurrency: "unbounded" }
    );
    return {
        calendar: { firstDayOfMonth, firstWeekday, zone } satisfies InsightsCalendar,
        currency,
        period: PERIODS.get(period) ?? ("week" as const),
        showCents,
        use24HourClock,
    };
});

const loadCategories = (db: SpendDb) =>
    attempt("categories", () =>
        db
            .select({
                color: categoriesTable.color,
                emoji: categoriesTable.emoji,
                icon: categoriesTable.icon,
                id: categoriesTable.id,
                income: categoriesTable.income,
                name: categoriesTable.name,
                parentId: categoriesTable.parentId,
                sortOrder: categoriesTable.sortOrder,
            })
            .from(categoriesTable)
            .where(isNull(categoriesTable.deletedAt))
            .orderBy(asc(categoriesTable.sortOrder), asc(categoriesTable.name))
    );

/** Formatted here: the widget's `JSContext` cannot call `formatAmount`. */
const justAfter = (at: Date) => new Date(at.getTime() + 1);

export const buildWidgetProps = Effect.fn("Widgets.buildProps")(function* buildWidgetProps(
    db: SpendDb,
    now: Date = new Date(),
    zone = DEVICE_ZONE
) {
    const { calendar, currency, period, showCents } = yield* loadSettings(db, zone);
    const today = zonedCalendar(zone).startOfDay(now);
    const money = (value: number, code = currency) => formatAmount(value, code, showCents);
    const whole = (value: number, code = currency) => formatAmount(value, code, false);
    const entryMoney = (value: number, code: string | null) => formatAmount(value, code ?? currency, showCents);

    const { budgets, categoriesById, categoryRows, contributions, entries, logged, wholeContributions } =
        yield* loadWidgetLedger(db, now, calendar);
    const watchEntries = yield* buildWatchEntries(db, now, entries, entryMoney, zone);
    const until = justAfter(now);

    return {
        Budget: buildBudget(budgets, now, categoriesById, money, whole, zone, currency),
        categories: categoryRows
            .filter((row) => row.parentId === null)
            .map((row) => ({
                color: row.color ?? WIDGET_PALETTE.light.ink,
                emoji: row.emoji ?? "",
                id: row.id,
                income: row.income,
                name: row.name ?? "",
            })),
        currency,
        Insights: {
            chrome: WIDGET_PALETTE,
            defaultPeriod: period,
            windows: {
                month: buildInsights(contributions, categoriesById, "month", now, calendar, money, currency),
                week: buildInsights(contributions, categoriesById, "week", now, calendar, money, currency),
                year: buildInsights(contributions, categoriesById, "year", now, calendar, money, currency),
            },
        },
        Ledger: {
            chrome: WIDGET_PALETTE,
            entries: watchEntries.map(({ amount, color, day, emoji, id, income, note }) => ({
                amount,
                color,
                day,
                emoji,
                id,
                income,
                note,
            })),
            headers: buildLedgerHeaders(logged, now, calendar, money, currency),
            url: DEEP_LINKS.log,
        },
        Log: {
            chrome: WIDGET_PALETTE,
            todayCount: countExpenses(logged, today, now),
            todayLabel: translateNow("common.today").toUpperCase(),
            todaySpent: approximateAmount(
                money(sumExpenses(logged, today, now)),
                !leavesUnvalued(logged, today, until, false),
                currency
            ),
            url: DEEP_LINKS.newExpense,
        },
        intentBudgets: buildIntentBudgets(budgets, categoriesById, money, whole, currency),
        showCents,
        watchEntries,
        week: buildWeek(wholeContributions, today, whole, zone),
        zeroSpent: money(0),
    } satisfies WidgetProps;
});

type Money = (value: number, code?: string) => string;

type EntryMoney = (value: number, code: string | null) => string;

/** The oldest date the widgets, the watch or a budget shows. Undefined reads everything, which rollover needs. */
function historyStart(
    now: Date,
    calendar: InsightsCalendar,
    oldestEntry: Date,
    budgets: readonly (Pick<typeof budgetsTable.$inferSelect, "rollover" | "startDate" | "type"> | undefined)[]
) {
    if (budgets.some((budget) => budget?.rollover)) {
        return undefined;
    }
    const zone = calendar.zone ?? DEVICE_ZONE;
    const { addDays, startOfDay } = zonedCalendar(zone);
    const starts = ledgerStarts(now, calendar);
    const watchStart = startOfDay(addDays(startOfDay(now), 1 - WEEK_DAYS));
    const budgetStarts = budgets.flatMap((budget) =>
        budget?.startDate ? [advanceBudgetWindow(budget.startDate, budget.type, now, zone).start.getTime()] : []
    );
    return new Date(
        Math.min(starts.week, starts.month, starts.year, watchStart.getTime(), oldestEntry.getTime(), ...budgetStarts)
    );
}

const loadWidgetLedger = Effect.fn("Widgets.loadLedger")(function* loadWidgetLedger(
    db: SpendDb,
    now: Date,
    calendar: InsightsCalendar
) {
    const zone = calendar.zone ?? DEVICE_ZONE;
    const valuation = yield* loadValuation(db);
    const [main] = yield* attempt("budgets", () =>
        db.select().from(mainBudgetTable).where(isNull(mainBudgetTable.deletedAt)).limit(1)
    );
    const categoryBudgets = yield* attempt("budgets", () =>
        db.select().from(budgetsTable).where(isNull(budgetsTable.deletedAt)).orderBy(asc(budgetsTable.dateCreated))
    );
    const recent = yield* loadRecentRows(db, now);

    const since = historyStart(now, calendar, recent.at(-1)?.date ?? now, [main, ...categoryBudgets]);
    const {
        entries: wholeContributions,
        logged,
        rows: contributions,
        wholeById,
    } = yield* loadContributionLedger(db, now, valuation, since);
    const categoryRows = yield* loadCategories(db);
    const categoriesById = new Map(categoryRows.map((row) => [row.id, row]));
    const entries = ledgerEntries(recent, categoriesById, wholeById, valuation);
    const { displayCurrency } = valuation;
    const { rates } = yield* loadValuationIn(
        db,
        displayCurrency,
        limitQuotes(main ? [main, ...categoryBudgets] : categoryBudgets)
    );
    const at = { displayCurrency, now, rates, zone };
    const expenses = categoryBudgets.length ? contributions.filter((row) => !row.income) : [];
    const wholeExpenses = main ? wholeContributions.filter((row) => !row.income) : [];
    const budgets = {
        categories: categoryBudgets.map((row) => ({ row, ...categoryBudgetFigures(row, expenses, at) })),
        main: main ? { row: main, ...overallBudgetFigures(main, wholeExpenses, at) } : null,
    };
    return { budgets, categoriesById, categoryRows, contributions, entries, logged, valuation, wholeContributions };
});

type WidgetLedger = Effect.Success<ReturnType<typeof loadWidgetLedger>>;
type WidgetBudgets = WidgetLedger["budgets"];
type WidgetBudget = WidgetBudgets["categories"][number] | NonNullable<WidgetBudgets["main"]>;

const ownLimit = ({ exact, limit, row }: WidgetBudget) =>
    unpricedLimit({ currency: row.currency, exact, limit, storedLimit: row.amount });

/** What a budget says next to its name. A limit no rate converts says itself, and what was spent. */
function budgetWords(budget: WidgetBudget, money: Money, whole: Money, currency: string) {
    const { amount, exact, leftover, overBudget, spent } = budget;
    const own = ownLimit(budget);
    const spentText = approximateAmount(whole(spent), exact, currency);
    if (own) {
        return {
            limit: whole(own.amount, own.currency),
            percent: whole(spent),
            remaining: approximateAmount(money(own.amount, own.currency), exact, currency),
            remainingCaption: translateNow("budgets.editor.limit"),
            spent: spentText,
        };
    }
    return {
        limit: whole(amount),
        percent: `${Math.round((amount > 0 ? spent / amount : 0) * 100)}%`,
        remaining: approximateAmount(money(Math.abs(leftover)), exact, currency),
        remainingCaption: translateNow(overBudget ? "budgets.suffix.over" : "budgets.suffix.left"),
        spent: spentText,
    };
}

/** The Budgets screen's own comparator: over-budget first, and the zero limit guarded (`spent / 0` is `Infinity`). */
function worstBudget(categories: WidgetBudgets["categories"]) {
    const [worst] = [...categories].sort(compareBudgetSeverity);
    return worst;
}

export const loadWidgetFigures = Effect.fn("Widgets.loadFigures")(function* loadWidgetFigures(
    db: SpendDb,
    now: Date,
    zone: LedgerZone
) {
    const settings = yield* loadSettings(db, zone);
    const today = zonedCalendar(zone).startOfDay(now);
    const { budgets, categoriesById, contributions, entries, logged, valuation } = yield* loadWidgetLedger(
        db,
        now,
        settings.calendar
    );
    const budget = budgets.main ?? worstBudget(budgets.categories);
    return {
        ...settings,
        budget: budget
            ? {
                  own: ownLimit(budget),
                  amount: budget.amount,
                  exact: budget.exact,
                  leftover: budget.leftover,
                  overBudget: budget.overBudget,
                  spent: budget.spent,
                  type: budget.row.type,
                  window: budget.window,
              }
            : null,
        categoriesById,
        contributions,
        entries,
        logged,
        todayCount: countExpenses(logged, today, now),
        todaySpent: sumExpenses(logged, today, now),
        valuation,
    };
});

function buildBudget(
    figures: WidgetBudgets,
    now: Date,
    categoriesById: ReadonlyMap<string, CategoryRow>,
    money: Money,
    whole: Money,
    zone: LedgerZone,
    currency: string
): BudgetWidgetProps {
    const empty: BudgetViewProps = {
        ...NO_BUDGET,
        name: translateNow("budgets.widget.none"),
        periodLabel: translateNow("budgets.name.default").toUpperCase(),
    };

    let overall = empty;
    if (figures.main) {
        const { row } = figures.main;
        overall = present(
            trimmedBudgetName(row.name) ?? translateNow("budgets.scope.everything"),
            true,
            figures.main,
            DEEP_LINKS.overallBudget
        );
    }

    let worst = empty;
    const ranked = worstBudget(figures.categories);
    if (ranked) {
        // Name precedence mirrors `usePerCategoryBudgets`.
        const rankedCategory = ranked.row.categoryId ? categoriesById.get(ranked.row.categoryId) : undefined;
        worst = present(
            trimmedBudgetName(ranked.row.name) ?? rankedCategory?.name ?? translateNow("budgets.name.default"),
            false,
            ranked,
            `${DEEP_LINKS.budgets}/${ranked.row.id}`
        );
    }

    return {
        chrome: WIDGET_PALETTE,
        views: { auto: overall.present ? overall : worst, overall, worst },
    };

    function present(name: string, isOverall: boolean, budget: WidgetBudget, url: string): BudgetViewProps {
        const { amount, overBudget: over, row, spent, window } = budget;
        const words = budgetWords(budget, money, whole, currency);
        const span = window.end.getTime() - window.start.getTime();
        const fraction = amount > 0 ? spent / amount : 0;
        return {
            elapsedFraction: clamp01(span > 0 ? (now.getTime() - window.start.getTime()) / span : 0),
            endsAt: window.end.getTime(),
            isOverall,
            ...words,
            name,
            over,
            periodLabel: translateNow(budgetPeriodPhrase(row.type)).toUpperCase(),
            present: true,
            rangeLabel: rangeLabel(window.start, window.end, zone),
            remainingCaption: words.remainingCaption.toUpperCase(),
            spentFraction: ownLimit(budget) ? null : clamp01(fraction),
            url,
        };
    }
}

function buildIntentBudgets(
    figures: WidgetBudgets,
    categoriesById: ReadonlyMap<string, CategoryRow>,
    money: Money,
    whole: Money,
    currency: string
): IntentBudgetProps[] {
    const view = (id: string, name: string, budget: WidgetBudget): IntentBudgetProps => ({
        ...budgetWords(budget, money, whole, currency),
        id,
        name,
        periodLabel: translateNow(budgetPeriodPhrase(budget.row.type)),
    });

    const out: IntentBudgetProps[] = [];

    if (figures.main) {
        const { row } = figures.main;
        out.push(
            view(
                OVERALL_BUDGET_ID,
                trimmedBudgetName(row.name) ?? translateNow("budgets.scope.everything"),
                figures.main
            )
        );
    }

    for (const budget of figures.categories) {
        const { row } = budget;
        const meta = row.categoryId ? categoriesById.get(row.categoryId) : undefined;
        out.push(
            view(row.id, trimmedBudgetName(row.name) ?? meta?.name ?? translateNow("budgets.name.default"), budget)
        );
    }

    return out;
}

function sumExpenses(rows: readonly Contribution[], start: Date, now: Date): number {
    const startMs = start.getTime();
    const nowMs = now.getTime();
    let total = 0;
    for (const row of rows) {
        const t = row.date.getTime();
        if (!row.income && t >= startMs && t <= nowMs) {
            total += row.amount;
        }
    }
    return total;
}

function countExpenses(rows: readonly Pick<Contribution, "date" | "id" | "income">[], start: Date, now: Date): number {
    const ids = new Set<string>();
    for (const row of rows) {
        const t = row.date.getTime();
        if (!row.income && t >= start.getTime() && t <= now.getTime()) {
            ids.add(row.id);
        }
    }
    return ids.size;
}

function buildWeek(contributions: readonly Contribution[], today: Date, whole: Money, zone: LedgerZone): WeekProps {
    const { addDays, startOfDay } = zonedCalendar(zone);
    const starts = Array.from({ length: WEEK_DAYS }, (_, index) => startOfDay(addDays(today, index - (WEEK_DAYS - 1))));
    const end = startOfDay(addDays(today, 1)).getTime();
    const values = starts.map(() => 0);
    const [firstStart] = starts;
    for (const row of contributions) {
        const t = row.date.getTime();
        if (row.income || firstStart === undefined || t < firstStart.getTime() || t >= end) {
            continue;
        }
        const index = starts.findLastIndex((start) => start.getTime() <= t);
        if (index !== -1) {
            values[index] = (values[index] ?? 0) + row.amount;
        }
    }
    const total = values.reduce((sum, value) => sum + value, 0);
    return {
        average: whole(total / WEEK_DAYS),
        days: starts.map((start, index) => ({
            label: weekdayInitial(start, undefined, zone),
            value: values[index] ?? 0,
        })),
    };
}

const loadRecentRows = (db: SpendDb, now: Date) =>
    attempt("entries", () =>
        db
            .select({
                amount: transactionsTable.amount,
                amountUsd: transactionsTable.amountUsd,
                categoryId: transactionsTable.categoryId,
                currency: transactionsTable.currency,
                customColor: transactionsTable.customColor,
                date: transactionsTable.date,
                emoji: transactionsTable.emoji,
                feeForId: transactionsTable.feeForId,
                id: transactionsTable.id,
                imageColor: transactionsTable.imageColor,
                income: transactionsTable.income,
                note: transactionsTable.note,
                transferId: transactionsTable.transferId,
            })
            .from(transactionsTable)
            .where(and(isNull(transactionsTable.deletedAt), lte(transactionsTable.date, now)))
            .orderBy(desc(transactionsTable.date))
            .limit(LEDGER_LIMIT)
    );

function ledgerEntries(
    rows: Effect.Success<ReturnType<typeof loadRecentRows>>,
    categoriesById: ReadonlyMap<string, CategoryRow>,
    wholeById: ReadonlyMap<string, number>,
    valuation: Valuation
) {
    const { displayCurrency, rates } = valuation;

    return rows.map((row) => {
        const category = row.categoryId ? categoriesById.get(row.categoryId) : undefined;
        // The figure the headers summed; an inexact entry keeps its own currency.
        const valued =
            row.currency !== null &&
            isExact({ ...row, dateKey: utcDateString(row.date.getTime()) }, displayCurrency, rates)
                ? wholeById.get(row.id)
                : undefined;
        return {
            amount: valued ?? row.amount,
            category: category?.name ?? "",
            // Identity precedence, matching the form.
            color: row.customColor ?? row.imageColor ?? category?.color ?? "#767676",
            currency: valued === undefined ? row.currency : displayCurrency,
            date: row.date,
            // The widget runtime does not link Hugeicons, so an icon identity degrades to its colour dot.
            emoji: row.emoji ?? category?.emoji ?? "",
            feeForId: row.feeForId,
            id: row.id,
            income: row.income,
            note: row.note,
            rootCategoryId: category?.parentId ?? row.categoryId,
            transferId: row.transferId,
        };
    });
}

const buildWatchEntries = Effect.fn("Widgets.buildWatchEntries")(function* buildWatchEntries(
    db: SpendDb,
    now: Date,
    rows: WidgetLedger["entries"],
    entryMoney: EntryMoney,
    zone: LedgerZone
) {
    const writeIds = yield* writeIdsByTransaction(db);
    return rows.map(({ amount, currency, date, feeForId, note, transferId, ...row }): WatchEntryProps => ({
        ...row,
        amount: entryMoney(amount, currency),
        at: date.getTime(),
        date: formatDateHeader(date, now, undefined, zone),
        day: formatDayHeader(date, now, undefined, zone),
        note: entryTitle({ categoryName: row.category, feeForId, income: row.income, note, transferId }, translateNow),
        writeId: writeIds.get(row.id) ?? null,
    }));
});

function ledgerStarts(now: Date, calendar: InsightsCalendar) {
    const start = (period: InsightsPeriod) => windowStart(period, now, 0, calendar).getTime();
    return { month: start("month"), week: start("week"), year: start("year") };
}

export function ledgerTotals(contributions: readonly Contribution[], now: Date, calendar: InsightsCalendar) {
    const starts = ledgerStarts(now, calendar);
    const todayStart = zonedCalendar(calendar.zone ?? DEVICE_ZONE)
        .startOfDay(now)
        .getTime();
    const totals = {
        month: { income: 0, spent: 0 },
        today: { income: 0, spent: 0 },
        week: { income: 0, spent: 0 },
        year: { income: 0, spent: 0 },
    };
    for (const row of contributions) {
        const time = row.date.getTime();
        if (time > now.getTime()) {
            continue;
        }
        const measure = row.income ? "income" : "spent";
        if (time >= starts.month) {
            totals.month[measure] += row.amount;
        }
        if (time >= starts.week) {
            totals.week[measure] += row.amount;
        }
        if (time >= starts.year) {
            totals.year[measure] += row.amount;
        }
        if (time >= todayStart) {
            totals.today[measure] += row.amount;
        }
    }
    return totals;
}

export function buildLedgerHeaders(
    contributions: readonly Contribution[],
    now: Date,
    calendar: InsightsCalendar,
    money: Money,
    currency: string
) {
    const starts = ledgerStarts(now, calendar);
    const todayStart = zonedCalendar(calendar.zone ?? DEVICE_ZONE)
        .startOfDay(now)
        .getTime();
    const until = new Date(now.getTime() + 1);
    const measures = (label: string, totals: WindowTotals, startMs: number) => {
        const net = totals.income - totals.spent;
        const start = new Date(startMs);
        const exactIncome = !leavesUnvalued(contributions, start, until, true);
        const exactSpent = !leavesUnvalued(contributions, start, until, false);
        const exactNet = !leavesUnvalued(contributions, start, until);
        return {
            income: { amount: approximateAmount(money(totals.income), exactIncome, currency), label, positive: true },
            net: { amount: approximateAmount(money(Math.abs(net)), exactNet, currency), label, positive: net >= 0 },
            spent: { amount: approximateAmount(money(totals.spent), exactSpent, currency), label, positive: false },
        } satisfies Record<LedgerHeaderMeasure, LedgerHeaderProps>;
    };

    const totals = ledgerTotals(contributions, now, calendar);
    return {
        month: measures(translateNow("insights.period.month").toUpperCase(), totals.month, starts.month),
        today: measures(translateNow("common.today").toUpperCase(), totals.today, todayStart),
        week: measures(translateNow("insights.period.week").toUpperCase(), totals.week, starts.week),
        year: measures(translateNow("insights.period.year").toUpperCase(), totals.year, starts.year),
    } satisfies Record<LedgerHeaderPeriod, Record<LedgerHeaderMeasure, LedgerHeaderProps>>;
}

export function buildInsights(
    contributions: readonly Contribution[],
    categoriesById: ReadonlyMap<string, CategoryRow>,
    period: InsightsPeriod,
    now: Date,
    calendar: InsightsCalendar,
    money: Money,
    currency: string,
    language: Language = runtimeLanguage()
): InsightsViewProps {
    const aggregate = aggregateInsightsWindows(
        contributions,
        categoriesById,
        period,
        "spent",
        now,
        0,
        calendar,
        language
    );
    const net = aggregate.income - aggregate.spent;
    const slices = aggregate.categories.slice(0, SLICE_LIMIT);
    const start = windowStart(period, now, 0, calendar);
    const end = windowEnd(period, now, 0, calendar);

    return {
        bars: aggregate.buckets.map((bucket) => ({
            x: bucket.label,
            y: bucket.value,
        })),
        income: approximateAmount(money(aggregate.income), !leavesUnvalued(contributions, start, end, true), currency),
        net: approximateAmount(money(Math.abs(net)), !leavesUnvalued(contributions, start, end), currency),
        netPositive: net >= 0,
        periodLabel: translateIn(language, PERIOD_EYEBROW[period]).toUpperCase(),
        rangeLabel: windowLabel(period, 0, now, calendar, language),
        slices: slices.map((slice) => ({
            amount: money(slice.amount),
            color: slice.color,
            fraction: slice.fraction,
            name: slice.name,
        })),
        spent: approximateAmount(money(aggregate.spent), !leavesUnvalued(contributions, start, end, false), currency),
        url: DEEP_LINKS.insights,
    };
}
