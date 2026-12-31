import { effectiveLimit } from "@outlayr/money/budget-rollover";
import { leavesMoneyOut, spentForCategory, spentForMain } from "@outlayr/money/budget-spent";
import { budgetStanding } from "@outlayr/money/budget-standing";
import type { StoredBudget } from "@outlayr/money/budget-standing";
import { advanceBudgetWindow, BUDGET_TYPE, periodEnd, previousPeriodStart } from "@outlayr/money/budget-window";
import { fromWall, wall, wallDay, wallMidnight } from "@outlayr/money/ledger-zone";
import { limitIn } from "@outlayr/money/valuation";

import { endOfDay, partsBetween, round, rowsBetween, startOfDay, total } from "./dashboard-series-ledger";
import type { Expense, Ledger, LedgerRow, Scope } from "./dashboard-series-ledger";
import { netWorthPoints } from "./dashboard-series-net-worth";
import { daysFrom, priorSlice } from "./dashboard-series-period";
import type { Period } from "./dashboard-series-period";
import { addDays, daysBetween } from "./ledger";
import type { LedgerBooks } from "./ledger-books";

export interface SeriesCategory {
    color: string;
    id: string;
    name: string;
    total: number;
}

/** One step of a series: its day under `date`, then a number under the key of each line. */
export type SeriesPoint = Record<string, number | string>;

const NEAR_HUE_DEGREES = 30;
const GRAY_SATURATION = 0.08;
const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const MAX_CHANNEL = 255;

function hueOf(color: string) {
    const match = HEX_COLOR.exec(color);
    if (!match) {
        return null;
    }
    const [red = 0, green = 0, blue = 0] = match.slice(1).map((channel) => Number.parseInt(channel, 16) / MAX_CHANNEL);
    const high = Math.max(red, green, blue);
    const spread = high - Math.min(red, green, blue);
    if (spread < GRAY_SATURATION) {
        return null;
    }
    const sector = (() => {
        if (high === red) {
            return ((green - blue) / spread) % 6;
        }
        return high === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
    })();
    return (sector * 60 + 360) % 360;
}

function hueGap(a: string, b: string) {
    const first = hueOf(a);
    const second = hueOf(b);
    if (first === null || second === null) {
        return 180;
    }
    const gap = Math.abs(first - second);
    return Math.min(gap, 360 - gap);
}

const clashes = (order: readonly { color: string }[]) =>
    order.filter((item, index) => index > 0 && hueGap(order[index - 1]?.color ?? "", item.color) < NEAR_HUE_DEGREES)
        .length;

export function stackOrder<Item extends { color: string; id: string; total: number }>(
    items: readonly Item[],
    base: string | null
) {
    const ranked = items.toSorted((a, b) => a.total - b.total || a.id.localeCompare(b.id));
    const order = [...ranked.filter((item) => item.id === base), ...ranked.filter((item) => item.id !== base)];
    const pinned = base !== null && order[0]?.id === base ? 1 : 0;
    let worst = clashes(order);
    for (let first = pinned; first < order.length && worst > 0; first += 1) {
        for (let second = first + 1; second < order.length && worst > 0; second += 1) {
            const a = order[first];
            const b = order[second];
            if (!a || !b) {
                continue;
            }
            order[first] = b;
            order[second] = a;
            const next = clashes(order);
            if (next < worst) {
                worst = next;
            } else {
                order[first] = a;
                order[second] = b;
            }
        }
    }
    return order;
}

export function categoriesOf(ledger: Ledger, rows: readonly LedgerRow[], base: string | null): SeriesCategory[] {
    const grouped = Map.groupBy(rows, (row) => row.topId);
    return stackOrder(
        [...grouped].flatMap(([id, members]) => {
            const category = ledger.categories.get(id);
            return category ? [{ ...category, total: total(ledger, members) }] : [];
        }),
        base
    );
}

interface DashboardScope extends Scope {
    category: string | null;
}

interface SpendSeries {
    categories: readonly SeriesCategory[];
    data: readonly SeriesPoint[];
    income: number;
    kept: number;
    keptAt: number;
    spent: number;
}

export function spendSeries(ledger: Ledger, period: Period, scope: DashboardScope): SpendSeries {
    const last = ledger.today < period.to ? ledger.today : period.to;
    const spend = rowsBetween(ledger, scope, period.from, last, false);
    const spendParts = partsBetween(ledger, scope, period.from, last, false);
    const income = rowsBetween(ledger, scope, period.from, last, true);
    const categories = categoriesOf(ledger, spendParts, scope.category);
    const spendByDay = Map.groupBy(spendParts, (row) => row.day);
    const incomeByDay = Map.groupBy(income, (row) => row.day);
    const running = new Map(categories.map((category) => [category.id, 0]));
    let earned = 0;
    const data = daysFrom(period.from, last).map((date) => {
        for (const row of spendByDay.get(date) ?? []) {
            running.set(row.topId, (running.get(row.topId) ?? 0) + row.amount);
        }
        for (const row of incomeByDay.get(date) ?? []) {
            earned += row.amount;
        }
        return {
            date,
            income: round(ledger, earned),
            ...Object.fromEntries([...running].map(([id, value]) => [id, round(ledger, value)])),
        };
    });
    const spent = total(ledger, spend);
    const earnedTotal = total(ledger, income);
    return {
        categories,
        data,
        income: earnedTotal,
        kept: round(ledger, earnedTotal - spent),
        keptAt: round(ledger, (earnedTotal + spent) / 2),
        spent,
    };
}

export interface Kpi {
    delta: number | null;
    prior: number;
    value: number;
}

interface Kpis {
    income: Kpi;
    kept: Kpi & { share: number | null };
    netWorth: Kpi;
    spent: Kpi;
}

export const change = (value: number, prior: number) => (prior === 0 ? null : (value - prior) / Math.abs(prior));

export function kpis(ledger: Ledger, period: Period, scope: Scope): Kpis {
    const through = ledger.today < period.to ? ledger.today : period.to;
    const prior = priorSlice(period, ledger.today, ledger.firstDayOfMonth);
    const figure = (from: string, to: string, income: boolean) =>
        total(ledger, rowsBetween(ledger, scope, from, to, income));
    const incomeNow = figure(period.from, through, true);
    const incomeBefore = figure(prior.from, prior.to, true);
    const spentNow = figure(period.from, through, false);
    const spentBefore = figure(prior.from, prior.to, false);
    const keptNow = round(ledger, incomeNow - spentNow);
    const keptBefore = round(ledger, incomeBefore - spentBefore);
    const asOf = Math.min(ledger.now, endOfDay(ledger, period.to));
    const [before, now] = netWorthPoints(ledger, scope, [Math.min(startOfDay(ledger, period.from) - 1, asOf), asOf]);
    const netBefore = before?.net ?? 0;
    const netNow = now?.net ?? 0;
    return {
        income: { delta: change(incomeNow, incomeBefore), prior: incomeBefore, value: incomeNow },
        kept: {
            delta: change(keptNow, keptBefore),
            prior: keptBefore,
            share: incomeNow > 0 ? keptNow / incomeNow : null,
            value: keptNow,
        },
        netWorth: { delta: change(netNow, netBefore), prior: netBefore, value: netNow },
        spent: { delta: change(spentNow, spentBefore), prior: spentBefore, value: spentNow },
    };
}

export function priorNetWorth(ledger: Ledger, period: Period, scope: Scope) {
    const prior = priorSlice(period, ledger.today, ledger.firstDayOfMonth);
    return netWorthPoints(ledger, scope, [endOfDay(ledger, prior.to)])[0]?.net ?? 0;
}

export interface CategoryBudget {
    effectiveLimit: number;
    /** False when a rate is missing: `spent` leaves money out, or `limit` can't convert and reads 0. */
    exact: boolean;
    from: string;
    /** The entries `spent` or the carried amount leave out. A carry reads windows before `from`. */
    leftOut: readonly string[];
    limit: number;
    overBudget: boolean;
    /** The limit as it was set, when no rate converts it. */
    ownLimit: { amount: number; currency: string } | null;
    period: string | null;
    remaining: number;
    runOut: { day: string; daysEarly: number } | null;
    spent: number;
    to: string;
}

type Budget = LedgerBooks["budgets"][number];

const budgetsByAge = (ledger: Ledger) =>
    ledger.books.budgets
        .filter((row) => row.deletedAt === null && row.categoryId !== null)
        .toSorted((a, b) => (a.dateCreated ?? 0) - (b.dateCreated ?? 0));

const allExpenses = new WeakMap<Ledger, readonly Expense[]>();

/** Every expense once, for the overall limit; a category's list repeats a row under its parent. */
function expensesOf(ledger: Ledger, categoryId: string | null): readonly Expense[] {
    if (categoryId !== null) {
        return ledger.expensesByCategory.get(categoryId) ?? [];
    }
    const kept = allExpenses.get(ledger);
    if (kept) {
        return kept;
    }
    const rows = ledger.spending.rows
        .filter((row) => !row.income)
        .map((row) => ({
            amount: row.amount,
            categoryId: row.categoryId,
            date: wall(row.at, ledger.offsetAt(row.at)),
            day: row.day,
            id: row.id,
            parentId: row.parentId,
            unvalued: row.unvalued,
        }));
    allExpenses.set(ledger, rows);
    return rows;
}

/** The instant a period is read at: its end once it is over, now while it runs, its first moment before it starts. */
export function periodInstant(ledger: Ledger, period: Period) {
    return period.from > ledger.today
        ? startOfDay(ledger, period.from)
        : Math.min(ledger.now, endOfDay(ledger, period.to));
}

// A window never opens before its anchor, and a phone keeps the anchor on its current window,
// so reading an earlier window steps the anchor back to it. Both days are in the ledger's own time.
function steppedBack(anchor: Date, type: number, now: Date) {
    let start = anchor;
    while (start.getTime() > now.getTime()) {
        const previous = previousPeriodStart(start, type, true);
        if (previous.getTime() === start.getTime()) {
            break;
        }
        start = previous;
    }
    return start;
}

function anchoredBy(ledger: Ledger, budget: StoredBudget, now: Date): StoredBudget {
    if (budget.startDate === null) {
        return budget;
    }
    const anchor = wall(budget.startDate, ledger.offsetAt(budget.startDate));
    const start = steppedBack(anchor, budget.type, now);
    return start === anchor ? budget : { ...budget, startDate: fromWall(start.getTime(), ledger.offsetAt) };
}

const wallAt = (ledger: Ledger, instant: number) => wall(instant, ledger.offsetAt(instant));

function readAt(ledger: Ledger, budget: StoredBudget, categoryId: string | null, now: Date) {
    const clock = {
        currency: ledger.currency,
        now,
        offsetAt: ledger.offsetAt,
        rates: ledger.limitRates,
    };
    const filed = expensesOf(ledger, categoryId);
    let leftOut: readonly string[] = [];
    const standing = budgetStanding(
        anchoredBy(ledger, budget, now),
        budget.rollover,
        (start, last) =>
            categoryId === null ? spentForMain(filed, start, last) : spentForCategory(filed, categoryId, start, last),
        (start, last) => {
            leftOut = filed.filter((row) => leavesMoneyOut([row], categoryId, start, last)).map((row) => row.id);
            return leftOut.length > 0;
        },
        clock
    );
    return { clock, filed, leftOut, standing };
}

function standingIn(ledger: Ledger, budget: StoredBudget, categoryId: string | null, now: Date): CategoryBudget {
    const { clock, filed, leftOut, standing } = readAt(ledger, budget, categoryId, now);
    const byDay = new Map<string, number>();
    for (const { amount, date, day } of filed) {
        if (day >= standing.from && day <= standing.to && date.getTime() <= clock.now.getTime()) {
            byDay.set(day, (byDay.get(day) ?? 0) + amount);
        }
    }
    let spent = 0;
    let runOutDay: string | null = null;
    for (const day of [...byDay.keys()].toSorted()) {
        spent += byDay.get(day) ?? 0;
        if (round(ledger, spent) > standing.effectiveLimit) {
            runOutDay = day;
            break;
        }
    }
    return {
        effectiveLimit: standing.effectiveLimit,
        exact: standing.exact,
        from: standing.from,
        leftOut,
        limit: standing.limit,
        overBudget: standing.overBudget,
        // A limit no rate converts has nothing remaining, so an amount there is a tiny one that rounded to zero.
        ownLimit:
            standing.exact ||
            standing.limit !== 0 ||
            standing.remaining !== 0 ||
            budget.amount === 0 ||
            budget.currency === null
                ? null
                : { amount: budget.amount, currency: budget.currency },
        period: standing.period,
        remaining: standing.remaining,
        runOut: runOutDay === null ? null : { day: runOutDay, daysEarly: daysBetween(runOutDay, standing.to) },
        spent: standing.spent,
        to: standing.to,
    };
}

/** The window holding `asOf`; `categoryId` null reads the limit against all spending. */
export const standingAt = (ledger: Ledger, budget: StoredBudget, categoryId: string | null, asOf: number) =>
    standingIn(ledger, budget, categoryId, wallAt(ledger, asOf));

function windowAt(ledger: Ledger, { startDate, type }: StoredBudget, now: Date) {
    const anchor = startDate === null ? new Date(wallMidnight(ledger.today)) : wallAt(ledger, startDate);
    return advanceBudgetWindow(steppedBack(anchor, type, now), type, now, true);
}

/**
 * The windows a range that crosses months holds, by the moment each opens, and the stretches to read. A week belongs
 * to the range it starts in and is read whole, so its limit and its spending cover the same days and the next range
 * never counts it again. While no week has started in the range, it reads the one holding its end, as a month does.
 */
function windowsOver(ledger: Ledger, budget: StoredBudget, range: Period, months: readonly Period[]) {
    const end = wallAt(ledger, periodInstant(ledger, range));
    if (budget.type !== BUDGET_TYPE.day && budget.type !== BUDGET_TYPE.week) {
        // Months can open on the 28th and then the 31st, so each is looked up instead of stepped to, and read alone.
        const windows = new Map(
            months.map((month) => {
                const { end: next, start } = windowAt(ledger, budget, wallAt(ledger, periodInstant(ledger, month)));
                return [start.getTime(), { last: new Date(Math.min(next.getTime() - 1, end.getTime())), start }];
            })
        );
        const spans = [...windows.values()];
        return { openings: spans.map((span) => span.start), spans };
    }
    const first = windowAt(ledger, budget, wallAt(ledger, startOfDay(ledger, range.from)));
    const openings: Date[] = [];
    let open = wallDay(first.start) < range.from ? first.end : first.start;
    while (open.getTime() <= end.getTime()) {
        openings.push(open);
        open = periodEnd(open, budget.type, true);
    }
    const [start] = openings;
    if (start === undefined) {
        const running = windowAt(ledger, budget, end).start;
        return { openings: [running], spans: [{ last: end, start: running }] };
    }
    const last = new Date(Math.min(open.getTime() - 1, wallAt(ledger, ledger.now).getTime()));
    return { openings, spans: [{ last, start }] };
}

/**
 * Every window a range holds, read as one. A window's leftover is already in the next one's carry, so only the carry
 * into the first counts beside the limits.
 */
function standingOver(
    ledger: Ledger,
    budget: StoredBudget,
    categoryId: string,
    range: Period,
    months: readonly Period[]
): CategoryBudget {
    const { openings, spans } = windowsOver(ledger, budget, range, months);
    const [opening] = openings;
    const last = spans.at(-1)?.last ?? wallAt(ledger, periodInstant(ledger, range));
    if (opening === undefined || openings.length === 1) {
        return standingIn(ledger, budget, categoryId, last);
    }
    const { filed, leftOut, standing } = readAt(ledger, budget, categoryId, opening);
    const limits = openings.map((open) =>
        limitIn(budget, new Date(fromWall(open.getTime(), ledger.offsetAt)), ledger.currency, ledger.limitRates)
    );
    const base = limits.reduce<number>((sum, limit) => sum + (limit ?? 0), 0);
    const amount = effectiveLimit(base, standing.carryOver);
    const spent = spans.reduce((sum, span) => sum + spentForCategory(filed, categoryId, span.start, span.last), 0);
    const missing = new Set([
        ...leftOut,
        ...filed
            .filter((row) => spans.some((span) => leavesMoneyOut([row], categoryId, span.start, span.last)))
            .map((row) => row.id),
    ]);
    const priced = !limits.includes(null);
    return {
        effectiveLimit: round(ledger, amount),
        exact: priced && missing.size === 0,
        from: wallDay(opening),
        leftOut: [...missing],
        limit: round(ledger, base),
        overBudget: priced && spent > amount,
        ownLimit:
            priced || budget.amount === 0 || budget.currency === null
                ? null
                : { amount: budget.amount, currency: budget.currency },
        period: standing.period,
        remaining: priced ? round(ledger, amount - spent) : 0,
        runOut: null,
        spent: round(ledger, spent),
        to: wallDay(new Date(windowAt(ledger, budget, last).end.getTime() - 1)),
    };
}

const standingOf = (ledger: Ledger, budget: Budget, categoryId: string, period: Period) =>
    standingAt(ledger, budget, categoryId, periodInstant(ledger, period));

export function categoryBudget(ledger: Ledger, categoryId: string, period: Period) {
    const budget = budgetsByAge(ledger).find((row) => row.categoryId === categoryId);
    return budget ? standingOf(ledger, budget, categoryId, period) : null;
}

function eachBudget(ledger: Ledger, read: (budget: Budget, categoryId: string) => CategoryBudget) {
    const standings = new Map<string, CategoryBudget>();
    for (const budget of budgetsByAge(ledger)) {
        if (budget.categoryId !== null && !standings.has(budget.categoryId)) {
            standings.set(budget.categoryId, read(budget, budget.categoryId));
        }
    }
    return standings;
}

export const categoryBudgets = (ledger: Ledger, period: Period) =>
    eachBudget(ledger, (budget, categoryId) => standingOf(ledger, budget, categoryId, period));

/** Each limit over every window of a range that crosses months; `months` are the range's own, cut to it. */
export const categoryBudgetsOver = (ledger: Ledger, range: Period, months: readonly Period[]) =>
    eachBudget(ledger, (budget, categoryId) => standingOver(ledger, budget, categoryId, range, months));

/** The budgets that run for exactly this month. A window may end on the month's last day or the day after it. */
export function monthlyBudgets(ledger: Ledger, month: Period) {
    const nextDay = addDays(month.to, 1);
    return [...categoryBudgets(ledger, month)].filter(
        ([, standing]) => standing.from === month.from && (standing.to === month.to || standing.to === nextDay)
    );
}
