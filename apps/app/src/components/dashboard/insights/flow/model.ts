import { merchantKey } from "@outlayr/money/merchant-key";

import { categoryBudget, change } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import { foldParts, partsBetween, round, rowsBetween, total } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow, Scope } from "@/lib/dashboard-series-ledger";
import { daysFrom, periodOf, priorSlice, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { addDays } from "@/lib/ledger";

import type { FlowView } from "./search";

export interface FlowEntry {
    accountId: string | null;
    amount: number;
    at: number;
    categoryId: string | null;
    day: string;
    id: string;
    merchant: string;
    topId: string;
}

const lastDay = (ledger: Ledger, span: Period) => (ledger.today < span.to ? ledger.today : span.to);

const entryOf = (row: LedgerRow, fallback: string): FlowEntry => ({
    accountId: row.accountId,
    amount: row.amount,
    at: row.at,
    categoryId: row.categoryId,
    day: row.day,
    id: row.id,
    merchant: row.note.trim() || fallback,
    topId: row.topId,
});

function entryName(ledger: Ledger, topId: string) {
    return ledger.categories.get(topId)?.name ?? "";
}

/** One entry per source, with split parts folded back together under the largest part's category. */
function spendEntries(ledger: Ledger, scope: Scope, from: string, to: string): FlowEntry[] {
    if (from > to) {
        return [];
    }
    const grouped = new Map<string, LedgerRow[]>();
    for (const part of partsBetween(ledger, scope, from, to, false)) {
        const known = grouped.get(part.id);
        if (known) {
            known.push(part);
        } else {
            grouped.set(part.id, [part]);
        }
    }
    const entries: FlowEntry[] = [];
    for (const members of grouped.values()) {
        const [first] = members;
        if (first === undefined) {
            continue;
        }
        let main = first;
        for (const part of members) {
            if (
                part.amount > main.amount ||
                (part.amount === main.amount && part.topId.localeCompare(main.topId) < 0)
            ) {
                main = part;
            }
        }
        const merged =
            members.length === 1
                ? first
                : {
                      ...first,
                      amount: round(
                          ledger,
                          members.reduce((sum, part) => sum + part.amount, 0)
                      ),
                      categoryId: main.categoryId,
                      topId: main.topId,
                  };
        entries.push(entryOf(merged, entryName(ledger, merged.topId)));
    }
    return entries;
}

export interface DepositSource {
    amount: number;
    id: string;
    name: string;
}

export interface DepositGroup {
    amount: number;
    count: number;
    day: string;
    sources: DepositSource[];
}

/** Actual income rows grouped by the day they landed. */
export function depositGroupsOf(ledger: Ledger, scope: Scope, from: string, to: string): DepositGroup[] {
    if (from > to) {
        return [];
    }
    const rows = rowsBetween(ledger, scope, from, to, true).filter((row) => row.amount !== 0);
    const byDay = Map.groupBy(rows, (row) => row.day);
    return [...byDay.entries()]
        .map(([day, members]): DepositGroup => {
            const bySource = Map.groupBy(members, (row) => row.topId);
            const sources = [...bySource.entries()]
                .map(([id, rowsOfSource]): DepositSource => ({
                    amount: total(ledger, rowsOfSource),
                    id,
                    name: entryName(ledger, id),
                }))
                .toSorted((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
            return {
                amount: total(ledger, members),
                count: members.length,
                day,
                sources,
            };
        })
        .toSorted((a, b) => a.day.localeCompare(b.day));
}

const SALARY_WORDS =
    /salary|payroll|paycheck|pay check|wage|sueldo|salario|nomina|nómina|salaire|paie|gehalt|lohn|salário|folha|stipendio|salaris|loon|給料|給与|급여|월급/i;

/** True only when every actual income category in the period names salary or payroll. */
export function salaryDepositsOf(ledger: Ledger, scope: Scope, from: string, to: string): boolean {
    if (from > to) {
        return false;
    }
    const rows = rowsBetween(ledger, scope, from, to, true).filter((row) => row.amount !== 0);
    if (rows.length === 0) {
        return false;
    }
    return rows.every((row) => SALARY_WORDS.test(entryName(ledger, row.topId)));
}

export interface CategorySpend {
    amount: number;
    entries: number;
    id: string;
    share: number;
}

export function categorySpendsOf(
    ledger: Pick<Ledger, "currency">,
    entries: readonly FlowEntry[],
    spent: number
): CategorySpend[] {
    const grouped = Map.groupBy(entries, (entry) => entry.topId);
    return [...grouped.entries()]
        .map(([id, members]): CategorySpend => {
            const amount = round(
                ledger,
                members.reduce((all, entry) => all + entry.amount, 0)
            );
            return {
                amount,
                entries: new Set(members.map((entry) => entry.id)).size,
                id,
                share: spent > 0 ? amount / spent : 0,
            };
        })
        .filter((category) => category.amount !== 0)
        .toSorted((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
}

export interface PayWindow {
    deposit: DepositGroup | null;
    from: string;
    income: number;
    index: number;
    net: number;
    sources: string[];
    spent: number;
    to: string;
}

export interface WeekTotal {
    from: string;
    spent: number;
    to: string;
    toDate: number;
}

function windowTotal(days: readonly string[], spendByDay: ReadonlyMap<string, number>) {
    return days.reduce((sum, day) => sum + (spendByDay.get(day) ?? 0), 0);
}

function payWindowsOf(
    ledger: Ledger,
    deposits: readonly DepositGroup[],
    days: readonly string[],
    spendByDay: ReadonlyMap<string, number>,
    from: string,
    last: string
): PayWindow[] {
    if (from > last) {
        return [];
    }
    const windows: PayWindow[] = [];
    const [first] = deposits;
    if (first !== undefined && first.day > from) {
        const to = addDays(first.day, -1);
        const spent = round(
            ledger,
            windowTotal(
                days.filter((day) => day >= from && day <= to),
                spendByDay
            )
        );
        windows.push({
            deposit: null,
            from,
            income: 0,
            index: 0,
            net: round(ledger, -spent),
            sources: [],
            spent,
            to,
        });
    }
    if (first === undefined) {
        if (windows.length === 0) {
            const spent = round(ledger, windowTotal(days, spendByDay));
            windows.push({
                deposit: null,
                from,
                income: 0,
                index: 0,
                net: round(ledger, -spent),
                sources: [],
                spent,
                to: last,
            });
        }
        return windows;
    }
    for (const [position, deposit] of deposits.entries()) {
        const next = deposits[position + 1];
        const to = next === undefined ? last : addDays(next.day, -1);
        if (deposit.day > last) {
            break;
        }
        const windowTo = to < last ? to : last;
        const spent = round(
            ledger,
            windowTotal(
                days.filter((day) => day >= deposit.day && day <= windowTo),
                spendByDay
            )
        );
        const sourceNames = [...new Set(deposit.sources.map((source) => source.name).filter((name) => name !== ""))];
        windows.push({
            deposit,
            from: deposit.day,
            income: deposit.amount,
            index: windows.length,
            net: round(ledger, deposit.amount - spent),
            sources: sourceNames,
            spent,
            to: windowTo,
        });
    }
    return windows;
}

function weeksOf(
    ledger: Ledger,
    days: readonly string[],
    spendByDay: ReadonlyMap<string, number>,
    from: string,
    last: string
): WeekTotal[] {
    if (from > last) {
        return [];
    }
    const weeks: WeekTotal[] = [];
    let cursor = from;
    let running = 0;
    let dayIndex = 0;
    let chunk = 0;
    while (cursor <= last) {
        const end = addDays(cursor, 6);
        const to = end < last ? end : last;
        let raw = 0;
        while (dayIndex < days.length) {
            const day = days[dayIndex];
            if (day === undefined || day > to) {
                break;
            }
            raw += spendByDay.get(day) ?? 0;
            dayIndex += 1;
        }
        const spent = round(ledger, raw);
        running += spent;
        weeks.push({ from: cursor, spent, to, toDate: round(ledger, running) });
        cursor = addDays(to, 1);
        chunk += 1;
        if (chunk > 400) {
            break;
        }
    }
    return weeks;
}

export interface FlowDay {
    cumulativeSpent: number;
    day: string;
    deposit: DepositGroup | null;
    entries: FlowEntry[];
    income: number;
    index: number;
    net: number;
    spent: number;
    topCategoryId: string | null;
}

export interface RunningNet {
    belowDeposit: { amount: number; day: string; windowIndex: number } | null;
    categories: CategorySpend[];
    days: FlowDay[];
    depositCount: number;
    deposits: DepositGroup[];
    firstWeekShare: number | null;
    hasDeposits: boolean;
    income: number;
    kept: number;
    payWindows: PayWindow[];
    salary: boolean;
    spent: number;
    weeks: WeekTotal[];
}

/** Cumulative income less spending in day order, starting from zero independently of account balances. */
export function runningNetOf(ledger: Ledger, span: Period, scope: Scope): RunningNet {
    const { from } = span;
    const last = lastDay(ledger, span);
    const dates = last < from ? [] : daysFrom(from, last);
    const entries = spendEntries(ledger, scope, from, last);
    const deposits = depositGroupsOf(ledger, scope, from, last);
    const depositByDay = new Map(deposits.map((group) => [group.day, group]));
    const entriesByDay = Map.groupBy(entries, (entry) => entry.day);
    const spendByDay = new Map<string, number>();
    for (const [day, dayEntries] of entriesByDay) {
        spendByDay.set(
            day,
            round(
                ledger,
                dayEntries.reduce((sum, entry) => sum + entry.amount, 0)
            )
        );
    }
    const incomeRows = rowsBetween(ledger, scope, from, last, true).filter((row) => row.amount !== 0);
    const income = total(ledger, incomeRows);
    const spent = round(
        ledger,
        entries.reduce((sum, entry) => sum + entry.amount, 0)
    );
    const kept = round(ledger, income - spent);
    let rawNet = 0;
    let rawSpent = 0;
    const days = dates.map((day, index): FlowDay => {
        const deposit = depositByDay.get(day) ?? null;
        const dayEntries = (entriesByDay.get(day) ?? []).toSorted((a, b) => a.at - b.at || a.id.localeCompare(b.id));
        const dayIncome = deposit?.amount ?? 0;
        const daySpent = spendByDay.get(day) ?? 0;
        rawNet += dayIncome - daySpent;
        rawSpent += daySpent;
        const byCategory = new Map<string, number>();
        for (const entry of dayEntries) {
            byCategory.set(entry.topId, (byCategory.get(entry.topId) ?? 0) + entry.amount);
        }
        const [top] = [...byCategory.entries()]
            .filter(([, amount]) => amount > 0)
            .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        return {
            cumulativeSpent: round(ledger, rawSpent),
            day,
            deposit,
            entries: dayEntries,
            income: dayIncome,
            index,
            net: round(ledger, rawNet),
            spent: daySpent,
            topCategoryId: top?.[0] ?? null,
        };
    });
    const categories = categorySpendsOf(ledger, entries, spent).map((category) => ({
        ...category,
        share: spent > 0 ? category.amount / spent : 0,
    }));
    const payWindows = payWindowsOf(ledger, deposits, dates, spendByDay, from, last);
    const weeks = weeksOf(ledger, dates, spendByDay, from, last);
    const firstWeekDays = dates.slice(0, 7);
    const firstWeekSpent = firstWeekDays.reduce((sum, day) => sum + (spendByDay.get(day) ?? 0), 0);
    let belowDeposit: RunningNet["belowDeposit"] = null;
    let depositWindow = 0;
    for (const window of payWindows) {
        if (window.deposit === null) {
            continue;
        }
        for (const day of days) {
            if (day.day < window.from || day.day > window.to || day.net >= 0) {
                continue;
            }
            const amount = round(ledger, -day.net);
            if (belowDeposit === null || amount > belowDeposit.amount) {
                belowDeposit = { amount, day: day.day, windowIndex: depositWindow };
            }
        }
        depositWindow += 1;
    }
    return {
        belowDeposit,
        categories,
        days,
        depositCount: deposits.reduce((sum, group) => sum + group.count, 0),
        deposits,
        firstWeekShare: spent > 0 && dates.length > 7 ? firstWeekSpent / spent : null,
        hasDeposits: deposits.length > 0,
        income,
        kept,
        payWindows,
        salary: salaryDepositsOf(ledger, scope, from, last),
        spent,
        weeks,
    };
}

export interface WaterfallBar {
    amount: number;
    categoryId: string | null;
    end: number;
    id: string;
    kind: "category" | "income" | "kept" | "spent";
    label: string;
    start: number;
}

const WATERFALL_STEPS = 7;

export interface Waterfall {
    bars: WaterfallBar[];
    categories: CategorySpend[];
    income: number;
    kept: number;
    spent: number;
}

/** Income down through each category to kept, with the running total on each step. */
export function waterfallOf(ledger: Ledger, span: Period, scope: Scope, incomeTracking: boolean): Waterfall {
    const { from } = span;
    const last = lastDay(ledger, span);
    const entries = spendEntries(ledger, scope, from, last);
    const income = total(
        ledger,
        rowsBetween(ledger, scope, from, last, true).filter((row) => row.amount !== 0)
    );
    const spent = round(
        ledger,
        entries.reduce((sum, entry) => sum + entry.amount, 0)
    );
    const kept = round(ledger, income - spent);
    const categories = categorySpendsOf(ledger, entries, spent).map((category) => ({
        ...category,
        share: spent > 0 ? category.amount / spent : 0,
    }));
    const bars: WaterfallBar[] = [];
    let running = 0;
    if (incomeTracking) {
        running = income;
        bars.push({ amount: income, categoryId: null, end: income, id: "income", kind: "income", label: "", start: 0 });
    } else {
        running = spent;
        bars.push({ amount: spent, categoryId: null, end: spent, id: "spent", kind: "spent", label: "", start: 0 });
    }
    const top = categories.slice(0, WATERFALL_STEPS);
    const rest = categories.slice(WATERFALL_STEPS);
    for (const category of top) {
        const start = running;
        running = round(ledger, running - category.amount);
        bars.push({
            amount: category.amount,
            categoryId: category.id,
            end: running,
            id: `category:${category.id}`,
            kind: "category",
            label: ledger.categories.get(category.id)?.name ?? category.id,
            start,
        });
    }
    if (rest.length > 0) {
        const amount = round(
            ledger,
            rest.reduce((sum, category) => sum + category.amount, 0)
        );
        const start = running;
        running = round(ledger, running - amount);
        bars.push({
            amount,
            categoryId: null,
            end: running,
            id: "category:other",
            kind: "category",
            label: "",
            start,
        });
    }
    if (incomeTracking) {
        bars.push({ amount: kept, categoryId: null, end: kept, id: "kept", kind: "kept", label: "", start: 0 });
    }
    return { bars, categories, income, kept, spent };
}

export interface DrillMerchant {
    amount: number;
    count: number;
    entries: FlowEntry[];
    key: string;
    name: string;
    raws: string[];
    share: number;
}

export interface SubcategorySpend {
    amount: number;
    id: string;
    merchant: string | null;
    name: string;
    share: number;
}

export interface Drill {
    budget: CategoryBudget | null;
    entries: FlowEntry[];
    merchants: DrillMerchant[];
    ofIncome: number | null;
    prior: Period;
    spent: number;
    subcategories: SubcategorySpend[];
    versus: { amount: number; delta: number | null } | null;
}

/** One category inside the span: where it went by merchant and subcategory, its entries and how it compares. */
export function drillOf(ledger: Ledger, span: Period, scope: Scope, categoryId: string, budgeted: boolean): Drill {
    const last = lastDay(ledger, span);
    const fallback = ledger.categories.get(categoryId)?.name ?? "";
    const parts = partsBetween(ledger, scope, span.from, last, false).filter((row) => row.topId === categoryId);
    const rows = foldParts(parts);
    const spent = total(ledger, rows);
    const income = total(ledger, rowsBetween(ledger, scope, span.from, last, true));
    const groups = Map.groupBy(
        rows.toSorted((a, b) => b.at - a.at),
        (row) => merchantKey(row.note) || merchantKey(fallback)
    );
    const merchants = [...groups.entries()]
        .map(([key, members]): DrillMerchant => {
            const amount = total(ledger, members);
            const note = members[0]?.note.trim() || fallback;
            return {
                amount,
                count: members.length,
                entries: members.toSorted((a, b) => b.at - a.at).map((row) => entryOf(row, fallback)),
                key,
                name: note,
                raws: [...new Set(members.map((row) => row.note.trim()).filter((raw) => raw !== ""))],
                share: spent > 0 ? amount / spent : 0,
            };
        })
        .toSorted((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
    const names = new Map(ledger.books.categories.map((row) => [row.localId, row.name ?? ""]));
    const subcategories = [...Map.groupBy(parts, (row) => row.categoryId ?? categoryId).entries()]
        .map(([id, members]): SubcategorySpend => {
            const amount = total(ledger, members);
            const merchantTotals = new Map<string, { amount: number; name: string }>();
            for (const row of members) {
                const key = merchantKey(row.note) || merchantKey(fallback);
                const note = row.note.trim() || fallback;
                const known = merchantTotals.get(key);
                if (known) {
                    known.amount += row.amount;
                } else {
                    merchantTotals.set(key, { amount: row.amount, name: note });
                }
            }
            const [top] = [...merchantTotals.values()].toSorted(
                (a, b) => b.amount - a.amount || a.name.localeCompare(b.name)
            );
            return {
                amount,
                id,
                merchant: top?.name ?? null,
                name: id === categoryId ? fallback : (names.get(id) ?? fallback),
                share: spent > 0 ? amount / spent : 0,
            };
        })
        .filter((category) => category.amount !== 0)
        .toSorted((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
    const before = priorSlice(span, ledger.today, ledger.firstDayOfMonth);
    const priorSpent = total(
        ledger,
        partsBetween(ledger, scope, before.from, before.to, false).filter((row) => row.topId === categoryId)
    );
    const opening = ledger.rows.reduce((day, row) => (row.day < day ? row.day : day), ledger.today);
    return {
        budget: budgeted ? categoryBudget(ledger, categoryId, span) : null,
        entries: rows.toSorted((a, b) => b.at - a.at).map((row) => entryOf(row, fallback)),
        merchants,
        ofIncome: income > 0 ? spent / income : null,
        prior: periodOf(before.key, ledger.firstDayOfMonth),
        spent,
        subcategories,
        versus:
            opening > before.to
                ? null
                : { amount: round(ledger, spent - priorSpent), delta: change(spent, priorSpent) },
    };
}

const sumOf = (series: readonly number[]) => series.reduce((all, value) => all + value, 0);

export interface CategoryHistoryRow {
    id: string;
    name: string;
    values: number[];
}

export interface CategoryHistory {
    months: Period[];
    rows: CategoryHistoryRow[];
    values: number[];
}

/** One category's last months, plus each subcategory's share of them, for the drill history. */
export function categoryHistoryOf(
    ledger: Ledger,
    span: Period,
    scope: Scope,
    categoryId: string,
    months: number
): CategoryHistory {
    const names = new Map(ledger.books.categories.map((row) => [row.localId, row.name ?? ""]));
    const periods = Array.from({ length: months }, (_, index) =>
        periodOf(shiftPeriodKey(span.key, index + 1 - months), ledger.firstDayOfMonth)
    );
    const subMap = new Map<string, number[]>();
    const values = periods.map((period, periodIndex) => {
        const to = lastDay(ledger, period);
        const parts = partsBetween(ledger, scope, period.from, to, false).filter((row) => row.topId === categoryId);
        const grouped = Map.groupBy(parts, (row) => row.categoryId ?? categoryId);
        for (const [id, members] of grouped) {
            let series = subMap.get(id);
            if (series === undefined) {
                series = Array.from({ length: months }, () => 0);
                subMap.set(id, series);
            }
            series[periodIndex] = total(ledger, members);
        }
        return total(ledger, foldParts(parts));
    });
    const rows = [...subMap.entries()]
        .map(([id, series]): CategoryHistoryRow => ({
            id,
            name: id === categoryId ? (ledger.categories.get(categoryId)?.name ?? "") : (names.get(id) ?? id),
            values: series,
        }))
        .filter((row) => row.values.some((value) => value !== 0))
        .toSorted((a, b) => sumOf(b.values) - sumOf(a.values) || a.name.localeCompare(b.name));
    return { months: periods, rows, values };
}

export type FlowHeadline =
    | { amount: number; kind: "incomeOff"; weekShare: number | null }
    | { amount: number; kind: "noIncome" }
    | { amount: number; kind: "spent" }
    | { amount: number; income: number; spent: number; kind: "deficit" }
    | {
          amount: number;
          depositCount: number;
          first: boolean;
          kept: number;
          kind: "beyond";
          salary: boolean;
          spent: number;
      }
    | { count: number; days: number; income: number; kept: number; kind: "deposits" }
    | { categoryId: string; income: number; kept: number; kind: "afterCategory"; percent: number; spent: number }
    | { income: number; kept: number; kind: "kept"; share: number | null }
    | {
          amount: number;
          categoryId: string;
          delta: number | null;
          kind: "category";
          share: number;
          usual: number | null;
      }
    | { kind: "empty" };

export interface HeadlineOptions {
    incomeTracking: boolean;
    usual: ReadonlyMap<string, number> | null;
    view: FlowView;
}

/** Picks the clearest true sentence of the period for the view and the numbers actually present. */
export function headlineOf(flow: RunningNet, { incomeTracking, usual, view }: HeadlineOptions): FlowHeadline {
    if (!incomeTracking) {
        return flow.spent === 0
            ? { kind: "empty" }
            : { amount: flow.spent, kind: "incomeOff", weekShare: flow.firstWeekShare };
    }
    if (flow.spent === 0 && flow.income === 0) {
        return { kind: "empty" };
    }
    if (flow.income <= 0) {
        return flow.spent > 0 ? { amount: flow.spent, kind: "noIncome" } : { kind: "empty" };
    }
    if (flow.kept < 0) {
        return { amount: Math.abs(flow.kept), income: flow.income, kind: "deficit", spent: flow.spent };
    }
    const top = flow.categories.find((category) => category.amount > 0) ?? null;
    if (view === "waterfall") {
        if (top !== null && flow.income - top.amount > 0) {
            return {
                categoryId: top.id,
                income: flow.income,
                kept: flow.kept,
                kind: "afterCategory",
                percent: flow.kept / (flow.income - top.amount),
                spent: flow.spent,
            };
        }
        return {
            income: flow.income,
            kept: flow.kept,
            kind: "kept",
            share: flow.income > 0 ? flow.kept / flow.income : null,
        };
    }
    if (flow.belowDeposit !== null) {
        return {
            amount: flow.belowDeposit.amount,
            depositCount: flow.depositCount,
            first: flow.belowDeposit.windowIndex === 0,
            kept: flow.kept,
            kind: "beyond",
            salary: flow.salary,
            spent: flow.spent,
        };
    }
    const sources = new Set(flow.deposits.flatMap((group) => group.sources.map((source) => source.id)));
    const sameDayCombined = flow.depositCount > flow.deposits.length;
    const irregular = flow.depositCount > 1 && flow.deposits.length > 1 && (sameDayCombined || sources.size > 1);
    if (irregular) {
        return {
            count: flow.depositCount,
            days: flow.deposits.length,
            income: flow.income,
            kept: flow.kept,
            kind: "deposits",
        };
    }
    if (top !== null && usual !== null) {
        const usualAmount = usual.get(top.id) ?? null;
        if (usualAmount !== null && usualAmount > 0) {
            const delta = top.amount - usualAmount;
            if (Math.abs(delta) >= usualAmount * 0.1) {
                return {
                    amount: top.amount,
                    categoryId: top.id,
                    delta,
                    kind: "category",
                    share: top.share,
                    usual: usualAmount,
                };
            }
        }
    }
    return {
        income: flow.income,
        kept: flow.kept,
        kind: "kept",
        share: flow.income > 0 ? flow.kept / flow.income : null,
    };
}
