import type { StoredBudget } from "@outlayr/money/budget-standing";
import { typicalOf, windowsOver } from "@outlayr/money/budget-typical";

import type { Budget, BudgetDraft, MainBudget } from "@/lib/budget-writes";
import { windowAnchorDay } from "@/lib/budget-writes";
import { periodInstant, standingAt } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import {
    endOfDay,
    foldParts,
    NEUTRAL_COLOR,
    round,
    startOfDay,
    UNCATEGORIZED_ID,
    UNCATEGORIZED_NAME,
} from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerCategory, LedgerRow } from "@/lib/dashboard-series-ledger";
import { daysFrom, periodKeyOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { addDays, daysBetween } from "@/lib/ledger";

import { isNear } from "./near";
import { OVERALL } from "./search";

export type Phase = "ahead" | "closed" | "current";

export type LineStatus = "held" | "near" | "notStarted" | "onTrack" | "over";

/** Prior windows used for typical spend, the draft preview and the overview. */
export const LOOKBACK = 4;
const HISTORY_WINDOWS = 6;

/** How far ahead the month stepper reaches, so a limit can be read before its month opens. */
export const MONTHS_AHEAD = 12;

export const phaseOf = (ledger: Pick<Ledger, "today">, from: string, to: string): Phase => {
    if (to < ledger.today) {
        return "closed";
    }
    return from > ledger.today ? "ahead" : "current";
};

export interface LinePace {
    /** What an even spend would have used through today; null outside the line's running window. */
    even: number | null;
    /** Where the window ends at today's rate; null outside the line's running window. */
    projected: number | null;
    /** The day a linear pace crosses the limit, while the window is still under it. */
    runOut: string | null;
}

/** A line's own window paced on its own, so a weekly or a daily limit reads like a monthly one. */
export function linePace(
    standing: Pick<CategoryBudget, "effectiveLimit" | "from" | "spent" | "to">,
    today: string
): LinePace {
    if (today < standing.from || today > standing.to) {
        return { even: null, projected: null, runOut: null };
    }
    const { effectiveLimit: limit, from, spent, to } = standing;
    const days = daysBetween(from, to) + 1;
    const elapsed = daysBetween(from, today) + 1;
    const perDay = spent / elapsed;
    const raw = perDay * days;
    // Dividing the spend across the days rounds, so a window exactly on its limit can project a hair past it.
    const overLimit = raw - limit > 1e-9 * Math.max(1, limit);
    const projected = overLimit ? raw : Math.min(raw, limit);
    const runOut = perDay > 0 && spent <= limit && overLimit ? addDays(from, Math.floor(limit / perDay)) : null;
    return { even: (limit * elapsed) / days, projected, runOut };
}

/** How many amounts these budgets leave out: entries once each, and limits no rate converts. */
export const leftOutOf = (standings: readonly CategoryBudget[], entries: readonly string[] = []) =>
    new Set([...entries, ...standings.flatMap((standing) => standing.leftOut)]).size +
    standings.filter((standing) => standing.ownLimit !== null).length;

export interface BudgetLine {
    budget: Budget | MainBudget;
    /** The stored limit before carry-over. */
    base: number;
    /** Null for the overall limit. */
    categoryId: string | null;
    /** Effective limit less the limit, which is what carry-over added or took away. */
    carry: number;
    color: string;
    /** The category's own name, which a custom budget name stands in for. */
    categoryName: string;
    customName: string | null;
    /** The effective limit: base plus carry, floored at zero. */
    effective: number;
    /** Where the window ends at today's rate; null outside a running window. */
    forecast: number | null;
    /** Spent per month across `sparkMonths`, oldest first. */
    history: readonly number[];
    id: string;
    /** What is left of the effective limit per day left in the running window. */
    leftPerDay: number | null;
    /** The day a linear pace crosses the limit, while the window is still under it. */
    outDate: string | null;
    pace: LinePace;
    standing: CategoryBudget;
    status: LineStatus;
    table: "budgets" | "mainBudget";
}

export interface OpenLine {
    categoryId: string;
    color: string;
    history: readonly number[];
    name: string;
    /** Of everything spent in the period. */
    share: number;
    spent: number;
}

export interface Pace {
    window: { from: string; to: string };
    /** Cumulative spending per day of the period, through today. */
    daily: readonly number[];
    days: readonly string[];
    daysLeft: number;
    /** What an even spend would have used by the start of today; null outside the running period. */
    even: number | null;
    /** Where the period ends at today's rate; null for a closed or planned period. */
    forecast: number | null;
    left: number;
    /** What is left per day left in the running period; null when none are left or it is over. */
    leftPerDay: number | null;
    limit: number;
    /** The day a linear pace crosses the limit, while it is still under it; null outside a running period. */
    outDate: string | null;
    runOut: { day: string; daysEarly: number } | null;
    spent: number;
}

export interface BudgetsOverview {
    hasData: boolean;
    lines: readonly BudgetLine[];
    open: readonly OpenLine[];
    overall: BudgetLine | null;
    pace: Pace | null;
    period: Period;
    phase: Phase;
    sparkMonths: readonly string[];
    totals: {
        /** Selected month, independent of the limits' own windows. */
        budgeted: number;
        limits: number;
        onTrack: number;
        open: number;
        over: number;
        /** Spending within each limit's own window. This and `limits` skip a limit no rate converts. */
        spent: number;
        total: number;
        uncategorized: number;
    };
}

/** What the KPIs and the panel read: the overall limit when there is one, otherwise the category limits together. */
export function headline(model: BudgetsOverview) {
    const { lines, overall, totals } = model;
    if (overall) {
        const { effectiveLimit, overBudget, ownLimit, remaining, spent } = overall.standing;
        return { known: ownLimit === null, left: remaining, limit: effectiveLimit, over: overBudget, spent };
    }
    const left = totals.limits - totals.spent;
    return {
        known: lines.some((line) => line.standing.ownLimit === null),
        left,
        limit: totals.limits,
        over: left < 0,
        spent: totals.spent,
    };
}

const liveBudgets = (ledger: Ledger) =>
    ledger.books.budgets
        .filter((row) => row.deletedAt === null && row.categoryId !== null && ledger.budgetTargets.has(row.categoryId))
        .toSorted((a, b) => (a.dateCreated ?? 0) - (b.dateCreated ?? 0));

export const liveMainBudget = (ledger: Ledger) => ledger.books.mainBudget.find((row) => row.deletedAt === null) ?? null;

/** Oldest first wins, as `categoryBudgets` reads it: a second row on one category is a sync leftover. */
export function budgetOf(ledger: Ledger, categoryId: string) {
    return liveBudgets(ledger).find((row) => row.categoryId === categoryId) ?? null;
}

/** Every category a new limit could take: each expense category, spent on or not, and whatever holds a limit. */
export function limitTargets(ledger: Ledger): ReadonlyMap<string, LedgerCategory> {
    const expenseCategories = ledger.books.categories.filter(
        (row) => row.deletedAt === null && row.parentId === null && !row.income
    );
    const spentOn = new Set(ledger.parts.filter((row) => !row.income).map((row) => row.topId));
    const targets = new Map<string, LedgerCategory>([
        ...expenseCategories.map((row): [string, LedgerCategory] => [
            row.localId,
            { color: row.color ?? NEUTRAL_COLOR, id: row.localId, name: row.name ?? UNCATEGORIZED_NAME },
        ]),
        // Budgets opens this dialog from any category with spending, so each of those stays a choice.
        ...[...ledger.categories].filter(([id]) => spentOn.has(id)),
        ...ledger.budgetTargets,
    ]);
    targets.delete(UNCATEGORIZED_ID);
    return targets;
}

const lastDay = (ledger: Ledger, period: Pick<Period, "to">) => (period.to < ledger.today ? period.to : ledger.today);

function spentByDay(ledger: Ledger, categoryId: string | null, from: string, to: string) {
    const rows =
        categoryId === null
            ? ledger.spending.rows.filter((row) => !row.income)
            : (ledger.expensesByCategory.get(categoryId) ?? []);
    return amountsByDay(rows, from, to);
}

function amountsByDay(rows: readonly Pick<LedgerRow, "day" | "amount">[], from: string, to: string) {
    const totals = new Map<string, number>();
    for (const row of rows) {
        if (row.day >= from && row.day <= to) {
            totals.set(row.day, (totals.get(row.day) ?? 0) + row.amount);
        }
    }
    return totals;
}

const spentIn = (ledger: Ledger, categoryId: string | null, from: string, to: string) =>
    round(
        ledger,
        [...spentByDay(ledger, categoryId, from, to).values()].reduce((sum, amount) => sum + amount, 0)
    );

/** Up to five months ending at `period`, never reaching before the first logged day. */
export function sparkMonthsOf(ledger: Ledger, period: Period) {
    const earliest = ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);
    const first = periodKeyOf(earliest, ledger.firstDayOfMonth);
    return Array.from({ length: LOOKBACK + 1 }, (_, index) => shiftPeriodKey(period.key, index - LOOKBACK)).filter(
        (key) => key >= first
    );
}

const monthTotals = (ledger: Ledger, categoryId: string | null, keys: readonly string[]) =>
    keys.map((key) => {
        const month = periodOf(key, ledger.firstDayOfMonth);
        return spentIn(ledger, categoryId, month.from, lastDay(ledger, month));
    });

export function statusFor(
    phase: Phase,
    limit: number,
    spent: number,
    currency: string,
    over = spent > limit
): LineStatus {
    if (phase === "ahead") {
        return "notStarted";
    }
    if (over) {
        return "over";
    }
    if (phase === "closed") {
        return "held";
    }
    return isNear(limit, spent, currency) ? "near" : "onTrack";
}

/** How close a limit is to breaking, which orders the table: a running window by where it is heading. */
function riskOf(line: BudgetLine, phase: Phase) {
    const limit = line.standing.effectiveLimit;
    const spent = phase === "current" ? (line.pace.projected ?? line.standing.spent) : line.standing.spent;
    if (limit <= 0) {
        return spent > 0 && line.standing.exact ? Number.POSITIVE_INFINITY : 0;
    }
    return spent / limit;
}

function lineOf(
    ledger: Ledger,
    budget: Budget | MainBudget,
    categoryId: string | null,
    asOf: number,
    sparkMonths: readonly string[]
): BudgetLine {
    const standing = standingAt(ledger, budget, categoryId, asOf);
    const target = categoryId === null ? null : ledger.budgetTargets.get(categoryId);
    // A past month can reference a still-open annual window with only a partial snapshot of its spend.
    const pace = asOf === ledger.now ? linePace(standing, ledger.today) : { even: null, projected: null, runOut: null };
    const phase = phaseOf(ledger, standing.from, standing.to);
    const daysLeft = daysBetween(ledger.today, standing.to) + 1;
    return {
        base: standing.limit,
        budget,
        carry: round(ledger, standing.effectiveLimit - standing.limit),
        categoryId,
        categoryName: target?.name ?? "",
        color: target?.color ?? "var(--color-app-muted)",
        customName: budget.name?.trim() || null,
        effective: standing.effectiveLimit,
        forecast: pace.projected === null ? null : round(ledger, pace.projected),
        history: monthTotals(ledger, categoryId, sparkMonths),
        id: budget.localId,
        leftPerDay:
            phase === "current" && pace.even !== null && daysLeft > 0 && standing.remaining > 0
                ? round(ledger, standing.remaining / daysLeft)
                : null,
        outDate: pace.runOut,
        pace,
        standing,
        status: statusFor(phase, standing.effectiveLimit, standing.spent, ledger.currency, standing.overBudget),
        table: categoryId === null ? "mainBudget" : "budgets",
    };
}

interface Share {
    from: string;
    to: string;
    limit: number;
    perDay: ReadonlyMap<string, number>;
    spent: number;
}

const shareOf = (ledger: Ledger, line: BudgetLine): Share => ({
    from: line.standing.from,
    to: line.standing.to,
    limit: line.standing.effectiveLimit,
    perDay: spentByDay(ledger, line.categoryId, line.standing.from, line.standing.to),
    spent: line.standing.spent,
});

// A child's limit sits inside its parent's, so a day both windows cover counts once, against the parent,
// and the child keeps the slice of its limit that falls on its other days.
function childShare(ledger: Ledger, line: BudgetLine, parent: BudgetLine, through: string): Share {
    const { from, to } = parent.standing;
    const days = daysFrom(line.standing.from, line.standing.to);
    const own = days.filter((day) => day < from || day > to);
    const perDay = new Map(
        [...shareOf(ledger, line).perDay].filter(([day]) => day <= through && (day < from || day > to))
    );
    return {
        from: line.standing.from,
        to: line.standing.to,
        limit: round(ledger, days.length === 0 ? 0 : (line.standing.effectiveLimit * own.length) / days.length),
        perDay,
        spent: round(
            ledger,
            [...perDay.values()].reduce((sum, amount) => sum + amount, 0)
        ),
    };
}

function paceOf(ledger: Ledger, period: Period, phase: Phase, shares: readonly Share[]) {
    if (phase === "ahead" || shares.length === 0) {
        return null;
    }
    const limit = round(
        ledger,
        shares.reduce((sum, share) => sum + share.limit, 0)
    );
    const spent = round(
        ledger,
        shares.reduce((sum, share) => sum + share.spent, 0)
    );
    // Mixed cadences share one timeline spanning their windows. Project each non-overlapping share
    // at its own rate, since the combined spend has no single elapsed fraction or run-out date.
    const from = shares.reduce(
        (first, share) => (share.from < first ? share.from : first),
        shares[0]?.from ?? period.from
    );
    const to = shares.reduce((last, share) => (share.to > last ? share.to : last), shares[0]?.to ?? period.to);
    const through = lastDay(ledger, period);
    const days = daysFrom(from, through < to ? through : to);
    let running = 0;
    const daily = days.map((day) => {
        running += shares.reduce((sum, share) => sum + (share.perDay.get(day) ?? 0), 0);
        return round(ledger, running);
    });
    const crossed = daily.findIndex((value) => value > limit);
    const runOutDay = crossed === -1 ? null : days[crossed];
    const daysLeft = phase === "current" ? daysBetween(ledger.today, to) + 1 : 0;
    const left = round(ledger, limit - spent);
    const mixed = shares.some((share) => share.from !== from || share.to !== to);
    const rates = mixed ? shares : [{ from, to, limit, spent }];
    const projections = rates.map((share) => linePace({ ...share, effectiveLimit: share.limit }, ledger.today));
    const current = phase === "current";
    const even = rates.reduce((sum, rate) => {
        const elapsed = daysBetween(rate.from, ledger.today);
        return sum + (rate.limit * elapsed) / (daysBetween(rate.from, rate.to) + 1);
    }, 0);
    return {
        window: { from, to },
        daily,
        days,
        daysLeft,
        even: current ? round(ledger, even) : null,
        forecast: current
            ? round(
                  ledger,
                  projections.reduce((sum, rate) => sum + (rate.projected ?? 0), 0)
              )
            : null,
        left,
        leftPerDay: phase === "current" && daysLeft > 0 && left > 0 ? round(ledger, left / daysLeft) : null,
        limit,
        outDate: current && !mixed ? (projections[0]?.runOut ?? null) : null,
        runOut: runOutDay ? { day: runOutDay, daysEarly: daysBetween(runOutDay, to) } : null,
        spent,
    } satisfies Pace;
}

const overviewMemo = new WeakMap<Ledger, Map<string, BudgetsOverview>>();

/**
 * The compiled screen keys this on its search params too, so a ledger keeps its months:
 * opening a row or switching tabs must not reread every limit.
 */
export function budgetsOverview(ledger: Ledger, period: Period): BudgetsOverview {
    const memo = overviewMemo.get(ledger) ?? new Map<string, BudgetsOverview>();
    overviewMemo.set(ledger, memo);
    const key = `${period.from}|${period.to}`;
    const kept = memo.get(key);
    if (kept) {
        return kept;
    }
    const overview = readOverview(ledger, period);
    memo.set(key, overview);
    return overview;
}

const hasLimit = (ledger: Ledger, row: LedgerRow) =>
    ledger.budgetTargets.has(row.topId) || (row.categoryId !== null && ledger.budgetTargets.has(row.categoryId));

function monthSpending(ledger: Ledger, from: string, through: string) {
    let total = 0;
    let categorized = 0;
    let budgeted = 0;
    for (const row of ledger.spending.parts) {
        if (row.income || row.day < from || row.day > through) {
            continue;
        }
        total += row.amount;
        if (hasLimit(ledger, row)) {
            budgeted += row.amount;
        } else if (row.topId === UNCATEGORIZED_ID) {
            continue;
        }
        categorized += row.amount;
    }
    // Converted splits can have fractional cents. Round the subtotals before taking differences.
    categorized = round(ledger, categorized);
    budgeted = round(ledger, budgeted);
    total = round(ledger, total);
    return {
        budgeted,
        open: round(ledger, categorized - budgeted),
        total,
        uncategorized: round(ledger, total - categorized),
    };
}

const openParts = (ledger: Ledger, categoryId: string) =>
    ledger.spending.parts.filter((row) => !row.income && row.topId === categoryId && !hasLimit(ledger, row));

const openSpend = (ledger: Ledger, parts: readonly LedgerRow[], from: string, to: string) =>
    round(
        ledger,
        parts.reduce((sum, row) => (row.day >= from && row.day <= to ? sum + row.amount : sum), 0)
    );

/** Every limit read against one month; an ahead month reads each limit on its first day, before anything is spent. */
function readOverview(ledger: Ledger, period: Period): BudgetsOverview {
    const phase = phaseOf(ledger, period.from, period.to);
    const asOf = periodInstant(ledger, period);
    const sparkMonths = phase === "ahead" ? [] : sparkMonthsOf(ledger, period);
    const seen = new Set<string>();
    const lines: BudgetLine[] = [];
    for (const budget of liveBudgets(ledger)) {
        const { categoryId } = budget;
        if (categoryId !== null && !seen.has(categoryId)) {
            seen.add(categoryId);
            lines.push(lineOf(ledger, budget, categoryId, asOf, sparkMonths));
        }
    }
    lines.sort((a, b) => b.standing.spent - a.standing.spent || b.standing.effectiveLimit - a.standing.effectiveLimit);
    // Ties keep the order above: a stable sort by how close each limit is to breaking.
    if (phase !== "ahead") {
        lines.sort((a, b) => riskOf(b, phase) - riskOf(a, phase));
    }
    const main = liveMainBudget(ledger);
    const overall = main ? lineOf(ledger, main, null, asOf, sparkMonths) : null;
    const through = lastDay(ledger, period);
    const spending = monthSpending(ledger, period.from, through);
    const open =
        phase === "ahead"
            ? []
            : [...ledger.categories.values()]
                  .filter((category) => category.id !== UNCATEGORIZED_ID && !seen.has(category.id))
                  .map((category) => {
                      const parts = openParts(ledger, category.id);
                      const spent = openSpend(ledger, parts, period.from, through);
                      return {
                          categoryId: category.id,
                          color: category.color,
                          history: sparkMonths.map((key) => {
                              const month = periodOf(key, ledger.firstDayOfMonth);
                              return openSpend(ledger, parts, month.from, lastDay(ledger, month));
                          }),
                          name: category.name,
                          share: spending.total > 0 ? spent / spending.total : 0,
                          spent,
                      };
                  })
                  .filter((line) => line.spent > 0)
                  .toSorted((a, b) => b.spent - a.spent);
    const sum = (values: readonly number[]) =>
        round(
            ledger,
            values.reduce((acc, value) => acc + value, 0)
        );
    // A limit no rate converts has nothing to set its spending against, so the totals skip both, as Home's do.
    const priced = lines.filter((line) => line.standing.ownLimit === null);
    const byCategory = new Map(priced.map((line) => [line.categoryId, line]));
    const shares = priced.map((line) => {
        const target = line.categoryId === null ? undefined : ledger.budgetTargets.get(line.categoryId);
        const parent = target && target.id !== target.topId ? byCategory.get(target.topId) : undefined;
        return parent ? childShare(ledger, line, parent, through) : shareOf(ledger, line);
    });
    const over = lines.filter((line) => line.standing.overBudget).length;
    return {
        hasData: ledger.rows.length > 0,
        lines,
        open,
        overall,
        pace: paceOf(ledger, period, phase, overall ? [shareOf(ledger, overall)] : shares),
        period,
        phase,
        sparkMonths,
        totals: {
            ...spending,
            limits: sum(shares.map((share) => share.limit)),
            onTrack: lines.length - over,
            over,
            spent: sum(shares.map((share) => share.spent)),
        },
    };
}

export interface BudgetWindowSpend {
    from: string;
    /** The entries this window's figures leave out. */
    leftOut: readonly string[];
    /** The limit for that window, carry included; null when the category has none, or no rate converts it. */
    limit: number | null;
    phase: Phase;
    spent: number;
    to: string;
}

export interface Typical {
    amount: number | null;
    from: string | null;
    to: string | null;
}

function typicalAcross(windows: readonly BudgetWindowSpend[]): Typical {
    const closed = windows.filter((window) => window.phase === "closed");
    const spending = closed.filter((window) => window.spent > 0);
    return {
        amount: typicalOf(closed.map((window) => window.spent)),
        from: spending[0]?.from ?? null,
        to: spending.at(-1)?.from ?? null,
    };
}

/** Include the window holding `asOf`, oldest first. */
function windowsBack(
    ledger: Ledger,
    budget: StoredBudget,
    categoryId: string | null,
    asOf: number,
    count = HISTORY_WINDOWS
) {
    const windows: BudgetWindowSpend[] = [];
    let at = asOf;
    for (let index = 0; index < count; index += 1) {
        const standing = standingAt(ledger, budget, categoryId, at);
        windows.unshift({
            from: standing.from,
            leftOut: standing.leftOut,
            limit: standing.ownLimit ? null : standing.effectiveLimit,
            phase: phaseOf(ledger, standing.from, standing.to),
            spent: standing.spent,
            to: standing.to,
        });
        at = endOfDay(ledger, addDays(standing.from, -1));
    }
    return windows;
}

function monthsBack(ledger: Ledger, parts: readonly LedgerRow[], key: string) {
    return Array.from({ length: HISTORY_WINDOWS }, (_, index) => {
        const month = periodOf(shiftPeriodKey(key, index + 1 - HISTORY_WINDOWS), ledger.firstDayOfMonth);
        return {
            from: month.from,
            leftOut: parts
                .filter((row) => row.unvalued && row.day >= month.from && row.day <= lastDay(ledger, month))
                .map((row) => row.id),
            limit: null,
            phase: phaseOf(ledger, month.from, month.to),
            spent: openSpend(ledger, parts, month.from, lastDay(ledger, month)),
            to: month.to,
        } satisfies BudgetWindowSpend;
    });
}

/** The history chart follows the budget’s own cadence. */
export function overallHistory(ledger: Ledger, budget: StoredBudget, period: Period) {
    return windowsBack(ledger, budget, null, periodInstant(ledger, period));
}

export interface BudgetDetail {
    categoryId: string;
    color: string;
    /** Cumulative spending per day of the window, through today. */
    daily: readonly number[];
    days: readonly string[];
    /** Counting today in the running window, every day in one that has not opened, none in a closed one. */
    daysLeft: number;
    /** Oldest first; the one being read is at `selected`, or -1 for a window that has not opened. */
    history: readonly BudgetWindowSpend[];
    line: BudgetLine | null;
    name: string;
    phase: Phase;
    rows: readonly LedgerRow[];
    selected: number;
    /** Of everything spent in the same days. */
    share: number;
    spent: number;
    typical: Typical;
    window: { from: string; to: string };
}

const contributes = (row: LedgerRow, categoryId: string) =>
    row.categoryId === categoryId || row.parentId === categoryId || row.topId === categoryId;

export function budgetDetail(ledger: Ledger, categoryId: string, period: Period): BudgetDetail | null {
    const target = ledger.budgetTargets.get(categoryId);
    const category = target ?? ledger.categories.get(categoryId);
    if (!category || categoryId === UNCATEGORIZED_ID) {
        return null;
    }
    const budget = budgetOf(ledger, categoryId);
    const asOf = periodInstant(ledger, period);
    const line = budget ? lineOf(ledger, budget, categoryId, asOf, []) : null;
    const window = line ? { from: line.standing.from, to: line.standing.to } : { from: period.from, to: period.to };
    const phase = phaseOf(ledger, window.from, window.to);
    const through = lastDay(ledger, period.to < window.to ? period : window);
    const parts = budget
        ? ledger.spending.parts.filter((row) => !row.income && contributes(row, categoryId))
        : openParts(ledger, categoryId);
    const rows = foldParts(parts.filter((row) => row.day >= window.from && row.day <= through)).toSorted(
        (a, b) => b.at - a.at
    );
    const spent = line ? line.standing.spent : openSpend(ledger, parts, window.from, through);
    const days = phase === "ahead" ? [] : daysFrom(window.from, through);
    const perDay = amountsByDay(parts, window.from, through);
    let running = 0;
    const daily = days.map((day) => {
        running += perDay.get(day) ?? 0;
        return round(ledger, running);
    });
    const back = (at: number, key: string) =>
        budget ? windowsBack(ledger, budget, categoryId, at) : monthsBack(ledger, parts, key);
    // A closed or ahead window shows the bars up to the running one; a closed one further back shows its own.
    const currentKey = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    let history = phase === "current" ? back(asOf, period.key) : back(ledger.now, currentKey);
    let selected = history.findIndex((each) => each.from === window.from);
    // The extra chart bar must not shift the historical window used for typical spend.
    const start = HISTORY_WINDOWS - LOOKBACK - 1;
    if (selected < start && phase === "closed") {
        history = back(asOf, period.key);
        selected = history.length - 1;
    }
    const total = phase === "ahead" ? 0 : spentIn(ledger, null, window.from, through);
    return {
        categoryId,
        color: category.color,
        daily,
        days,
        daysLeft: phase === "closed" ? 0 : daysBetween(phase === "ahead" ? window.from : ledger.today, window.to) + 1,
        history,
        line,
        name: category.name,
        phase,
        rows,
        selected,
        share: total > 0 ? spent / total : 0,
        spent,
        typical: typicalAcross(history.slice(start, selected === -1 ? undefined : selected)),
        window,
    };
}

/** The rows the detail lists for a whole period: every expense, one row per entry or installment, newest first. */
function expenseRows(ledger: Ledger, from: string, to: string) {
    return foldParts(ledger.spending.parts.filter((row) => !row.income && row.day >= from && row.day <= to)).toSorted(
        (a, b) => b.at - a.at
    );
}

function detailOf(
    ledger: Ledger,
    line: BudgetLine,
    history: readonly BudgetWindowSpend[],
    through: string,
    rows: readonly LedgerRow[],
    spent: number,
    total: number
): BudgetDetail {
    const window = { from: line.standing.from, to: line.standing.to };
    const phase = phaseOf(ledger, window.from, window.to);
    const days = phase === "ahead" ? [] : daysFrom(window.from, through);
    const perDay = spentByDay(ledger, line.categoryId, window.from, through);
    let running = 0;
    const daily = days.map((day) => {
        running += perDay.get(day) ?? 0;
        return round(ledger, running);
    });
    const selected = history.findIndex((each) => each.from === window.from);
    const start = HISTORY_WINDOWS - LOOKBACK - 1;
    return {
        categoryId: line.categoryId ?? OVERALL,
        color: line.color,
        daily,
        days,
        daysLeft: phase === "closed" ? 0 : daysBetween(phase === "ahead" ? window.from : ledger.today, window.to) + 1,
        history,
        line,
        name: line.customName ?? line.categoryName,
        phase,
        rows,
        selected,
        share: total > 0 ? spent / total : 0,
        spent,
        typical: typicalAcross(history.slice(start, selected === -1 ? undefined : selected)),
        window,
    };
}

/** The main budget read as a full page; null while no overall budget exists. */
export function overallDetail(ledger: Ledger, period: Period): BudgetDetail | null {
    const budget = liveMainBudget(ledger);
    if (!budget) {
        return null;
    }
    const asOf = periodInstant(ledger, period);
    const line = lineOf(ledger, budget, null, asOf, []);
    const { standing } = line;
    const phase = phaseOf(ledger, standing.from, standing.to);
    const through = lastDay(ledger, period.to < standing.to ? period : standing);
    const rows = phase === "ahead" ? [] : expenseRows(ledger, standing.from, through);
    const total = phase === "ahead" ? 0 : spentIn(ledger, null, standing.from, through);
    const history = overallHistory(ledger, budget, period);
    return detailOf(ledger, line, history, through, rows, standing.spent, total);
}

/** Six months of every category limit read together, the bars the overview aggregate shows without an overall limit. */
export function allBudgetsHistory(ledger: Ledger, period: Period): readonly BudgetWindowSpend[] {
    return Array.from({ length: HISTORY_WINDOWS }, (_, index) => {
        const key = shiftPeriodKey(period.key, index + 1 - HISTORY_WINDOWS);
        const month = periodOf(key, ledger.firstDayOfMonth);
        const phase = phaseOf(ledger, month.from, month.to);
        const overview = budgetsOverview(ledger, month);
        return {
            from: month.from,
            leftOut: overview.lines.flatMap((line) => line.standing.leftOut),
            limit: headline(overview).known ? overview.totals.limits : null,
            phase,
            spent: phase === "ahead" ? 0 : overview.totals.spent,
            to: month.to,
        };
    });
}

/** All budgeted categories read together, the screen the overall route shows without an overall limit. */
export function allBudgetsDetail(ledger: Ledger, period: Period): BudgetDetail {
    const overview = budgetsOverview(ledger, period);
    const window = overview.pace?.window ?? { from: period.from, to: period.to };
    const { phase } = overview;
    const through = lastDay(ledger, period);
    const priced = overview.lines.filter((line) => line.standing.ownLimit === null);
    const windows = new Map(priced.map((line) => [line.categoryId, line.standing]));
    const included = (id: string | null, day: string) => {
        const standing = windows.get(id);
        return standing && day >= standing.from && day <= standing.to;
    };
    const rows =
        phase === "ahead"
            ? []
            : foldParts(
                  ledger.spending.parts.filter(
                      (row) =>
                          !row.income &&
                          row.day <= through &&
                          (included(row.categoryId, row.day) || included(row.topId, row.day))
                  )
              ).toSorted((a, b) => b.at - a.at);
    const total = phase === "ahead" ? 0 : spentIn(ledger, null, window.from, through);
    const history = allBudgetsHistory(ledger, period);
    const selected = history.findIndex((each) => each.from === period.from);
    const start = HISTORY_WINDOWS - LOOKBACK - 1;
    const days = phase === "ahead" ? [] : daysFrom(window.from, through);
    return {
        categoryId: OVERALL,
        color: "var(--color-app-muted)",
        daily: overview.pace?.daily ?? [],
        days,
        daysLeft: phase === "closed" ? 0 : daysBetween(phase === "ahead" ? window.from : ledger.today, window.to) + 1,
        history,
        line: null,
        name: "",
        phase,
        rows,
        selected,
        share: total > 0 ? overview.totals.spent / total : 0,
        spent: overview.totals.spent,
        typical: typicalAcross(history.slice(start, selected === -1 ? undefined : selected)),
        window,
    };
}

/** What is left of a month's plan against the spending logged for that month. */
export function planLeftOf(ledger: Pick<Ledger, "currency">, planned: number, actual: number) {
    return round(ledger, planned - actual);
}

export interface LimitPreview {
    current: BudgetWindowSpend;
    daysLeft: number;
    /** Oldest first, the open window last. */
    history: readonly BudgetWindowSpend[];
    /** Closed windows that spent more than the draft limit, out of `closed`; null below three, or with no spend. */
    over: number | null;
    closed: number;
    typical: Typical;
}

/** What a draft limit would have meant: the window it opens now, the ones before it and how often they ran over. */
export function limitPreview(
    ledger: Ledger,
    categoryId: string | null,
    draft: Pick<BudgetDraft, "amount" | "startDay" | "type">
): LimitPreview {
    const anchor = draft.startDay ?? windowAnchorDay(ledger.today, draft.type, ledger);
    const stored: StoredBudget = {
        amount: Math.abs(draft.amount),
        amountUsd: null,
        currency: ledger.currency,
        dateCreated: null,
        rollover: false,
        startDate: startOfDay(ledger, anchor),
        type: draft.type,
    };
    const history = windowsBack(ledger, stored, categoryId, ledger.now, LOOKBACK + 1);
    const current = history.at(-1) ?? {
        from: ledger.today,
        leftOut: [],
        limit: null,
        phase: "current",
        spent: 0,
        to: ledger.today,
    };
    const closed = history.filter((window) => window.phase === "closed").map((window) => window.spent);
    // As on a phone: a verdict over fewer windows, or ones with nothing spent, is a sample size.
    const sampled = closed.length >= 3 && closed.some((spent) => spent > 0);
    return {
        closed: closed.length,
        current,
        daysLeft: current.phase === "current" ? daysBetween(ledger.today, current.to) + 1 : 0,
        history,
        over: sampled ? windowsOver(closed, Math.abs(draft.amount)) : null,
        typical: typicalAcross(history),
    };
}
