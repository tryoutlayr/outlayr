import { wallNoon } from "@outlayr/money/ledger-zone";

import { partsBetween, round, rowsBetween, total } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow, Scope } from "@/lib/dashboard-series-ledger";
import { daysFrom, periodKindOf, periodOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";

const DAYS_IN_WEEK = 7;
const MONTHS_IN_YEAR = 12;

export interface DayCategoryAmount {
    amount: number;
    id: string;
}

export interface DayCell {
    categories: readonly DayCategoryAmount[];
    day: string;
    entries: readonly LedgerRow[];
    entryCount: number;
    future: boolean;
    spent: number;
    today: boolean;
    topCategoryAmount: number;
    topCategoryId: string | null;
}

export interface MonthCell {
    categories: readonly DayCategoryAmount[];
    entries: readonly LedgerRow[];
    entryCount: number;
    future: boolean;
    key: string;
    period: Period;
    spent: number;
    topCategoryAmount: number;
    topCategoryId: string | null;
}

export interface CategoryTotal {
    amount: number;
    id: string;
    share: number;
}

export interface TopIncome {
    amount: number;
    categoryId: string;
}

export interface DaybookBase {
    categories: readonly CategoryTotal[];
    cumulative: ReadonlyMap<string, number>;
    entryCount: number;
    income: number;
    incomeCount: number;
    kept: number;
    merchantCount: number;
    period: Period;
    spent: number;
    topCategory: CategoryTotal | null;
    topIncome: TopIncome | null;
}

export interface DaybookCalendar extends DaybookBase {
    days: readonly DayCell[];
    kind: "month" | "week";
    leading: number;
    trailing: number;
}

export interface DaybookYear extends DaybookBase {
    kind: "year";
    months: readonly MonthCell[];
}

export type Daybook = DaybookCalendar | DaybookYear;

export const byId = (a: string, b: string) => {
    if (a < b) {
        return -1;
    }
    return a > b ? 1 : 0;
};

const sumAmount = (rows: readonly Pick<LedgerRow, "amount">[]) => rows.reduce((sum, row) => sum + row.amount, 0);

/** One row per entry and installment: split parts fold back together, led by the largest part's category. */
function entriesFromParts(ledger: Pick<Ledger, "currency">, parts: readonly LedgerRow[]): LedgerRow[] {
    const grouped = new Map<string, LedgerRow[]>();
    for (const part of parts) {
        const known = grouped.get(part.key);
        if (known) {
            known.push(part);
        } else {
            grouped.set(part.key, [part]);
        }
    }
    const entries: LedgerRow[] = [];
    for (const members of grouped.values()) {
        const [first] = members;
        if (first === undefined) {
            continue;
        }
        if (members.length === 1) {
            entries.push(first);
            continue;
        }
        let main = first;
        for (const part of members) {
            if (part.amount > main.amount || (part.amount === main.amount && byId(part.topId, main.topId) < 0)) {
                main = part;
            }
        }
        entries.push({
            ...first,
            amount: round(ledger, sumAmount(members)),
            categoryId: main.categoryId,
            original: members.reduce((sum, part) => sum + part.original, 0),
            topId: main.topId,
        });
    }
    return entries.toSorted((a, b) => b.amount - a.amount || byId(a.id, b.id) || byId(a.topId, b.topId));
}

function categoryAmountsOf(
    ledger: Pick<Ledger, "currency">,
    parts: readonly Pick<LedgerRow, "amount" | "topId">[]
): DayCategoryAmount[] {
    const totals = new Map<string, number>();
    for (const part of parts) {
        totals.set(part.topId, (totals.get(part.topId) ?? 0) + part.amount);
    }
    return [...totals]
        .map(([id, amount]) => ({ amount: round(ledger, amount), id }))
        .filter(({ amount }) => amount > 0)
        .toSorted((a, b) => b.amount - a.amount || byId(a.id, b.id));
}

function cellOf(ledger: Pick<Ledger, "currency">, parts: readonly LedgerRow[]) {
    const categories = categoryAmountsOf(ledger, parts);
    const [top] = categories;
    const entries = entriesFromParts(ledger, parts);
    return {
        categories,
        entries,
        entryCount: entries.length,
        spent: round(ledger, sumAmount(parts)),
        topCategoryAmount: top?.amount ?? 0,
        topCategoryId: top?.id ?? null,
    };
}

function cumulativeOf(ledger: Pick<Ledger, "currency">, keys: readonly string[], rawSpent: readonly number[]) {
    const cumulative = new Map<string, number>();
    let running = 0;
    for (const [index, key] of keys.entries()) {
        running += rawSpent[index] ?? 0;
        cumulative.set(key, round(ledger, running));
    }
    return cumulative;
}

function commonOf(
    ledger: Ledger,
    period: Period,
    scope: Scope,
    allParts: readonly LedgerRow[],
    entryCount: number,
    cumulative: ReadonlyMap<string, number>
): DaybookBase {
    const spent = round(ledger, sumAmount(allParts));
    const categories = categoryAmountsOf(ledger, allParts).map((category): CategoryTotal => ({
        ...category,
        share: spent > 0 ? category.amount / spent : 0,
    }));
    const incomeRows = rowsBetween(ledger, scope, period.from, period.to, true);
    const income = total(ledger, incomeRows);
    const incomesByCategory = new Map<string, number>();
    for (const row of incomeRows) {
        incomesByCategory.set(row.topId, (incomesByCategory.get(row.topId) ?? 0) + row.amount);
    }
    const topIncome =
        [...incomesByCategory]
            .map(([categoryId, amount]) => ({ amount: round(ledger, amount), categoryId }))
            .filter(({ amount }) => amount > 0)
            .toSorted((a, b) => b.amount - a.amount || byId(a.categoryId, b.categoryId))[0] ?? null;
    const entries = entriesFromParts(ledger, allParts);
    const merchants = new Set(entries.map((entry) => entry.note.trim()).filter((note) => note !== ""));
    return {
        categories,
        cumulative,
        entryCount,
        income,
        incomeCount: incomeRows.length,
        kept: round(ledger, income - spent),
        merchantCount: merchants.size,
        period,
        spent,
        topCategory: categories[0] ?? null,
        topIncome,
    };
}

function dayBook(ledger: Ledger, period: Period, scope: Scope, kind: "month" | "week"): DaybookCalendar {
    const allDays = daysFrom(period.from, period.to);
    const parts = partsBetween(ledger, scope, period.from, period.to, false);
    const partsByDay = new Map<string, LedgerRow[]>();
    for (const part of parts) {
        const known = partsByDay.get(part.day);
        if (known) {
            known.push(part);
        } else {
            partsByDay.set(part.day, [part]);
        }
    }
    const rawSpent = allDays.map((day) => sumAmount(partsByDay.get(day) ?? []));
    const cumulative = cumulativeOf(ledger, allDays, rawSpent);
    const days = allDays.map((day, index): DayCell => {
        const dayParts = partsByDay.get(day) ?? [];
        const cell = cellOf(ledger, dayParts);
        return {
            ...cell,
            day,
            future: day > ledger.today,
            spent: round(ledger, rawSpent[index] ?? 0),
            today: day === ledger.today,
        };
    });
    const firstWeekday = ledger.firstWeekday - 1;
    const weekday = new Date(wallNoon(period.from)).getUTCDay();
    const leading = kind === "week" ? 0 : (weekday - firstWeekday + DAYS_IN_WEEK) % DAYS_IN_WEEK;
    const trailing = kind === "week" ? 0 : (DAYS_IN_WEEK - ((leading + allDays.length) % DAYS_IN_WEEK)) % DAYS_IN_WEEK;
    const entryCount = days.reduce((sum, day) => sum + day.entryCount, 0);
    return {
        ...commonOf(ledger, period, scope, parts, entryCount, cumulative),
        days,
        kind,
        leading,
        trailing,
    };
}

function yearBook(ledger: Ledger, period: Period, scope: Scope): DaybookYear {
    const keys = Array.from(
        { length: MONTHS_IN_YEAR },
        (_, index) => `${period.key}-${String(index + 1).padStart(2, "0")}`
    );
    const allParts = partsBetween(ledger, scope, period.from, period.to, false);
    const rawSpent: number[] = [];
    const months = keys.map((key): MonthCell => {
        const monthPeriod = periodOf(key, ledger.firstDayOfMonth);
        const monthParts = partsBetween(ledger, scope, monthPeriod.from, monthPeriod.to, false);
        rawSpent.push(sumAmount(monthParts));
        const cell = cellOf(ledger, monthParts);
        return {
            ...cell,
            future: monthPeriod.from > ledger.today,
            key,
            period: monthPeriod,
        };
    });
    const cumulative = cumulativeOf(ledger, keys, rawSpent);
    const entryCount = months.reduce((sum, month) => sum + month.entryCount, 0);
    return {
        ...commonOf(ledger, period, scope, allParts, entryCount, cumulative),
        kind: "year",
        months,
    };
}

/** Per-day or per-month totals, top categories and entries for the Daybook calendar. */
export function calendarOf(ledger: Ledger, period: Period, scope: Scope): Daybook {
    const kind = periodKindOf(period.key) ?? "month";
    if (kind === "year") {
        return yearBook(ledger, period, scope);
    }
    return dayBook(ledger, period, scope, kind);
}

/** The period maximum caps dots unless the leader exceeds four times the runner-up. */
export function capOf(amounts: readonly number[]) {
    const positive = amounts.filter((amount) => amount > 0).toSorted((a, b) => b - a);
    const max = positive[0] ?? 0;
    const runnerUp = positive[1] ?? 0;
    if (max <= 0) {
        return 0;
    }
    return runnerUp > 0 && max > runnerUp * 4 ? runnerUp * 4 : max;
}

/** Diameter from the amount against the cap, clamped between the layout's minimum and maximum. */
export function dotDiameter(amount: number, cap: number, max: number, min: number) {
    if (amount <= 0 || cap <= 0) {
        return 0;
    }
    return Math.min(max, Math.max(min, max * Math.sqrt(amount / cap)));
}
