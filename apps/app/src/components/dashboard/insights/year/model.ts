import type { InstallmentPosition } from "@outlayr/money/installments-by-month";

import { categorySpend } from "../../../../lib/dashboard-series-insights";
import { inScope, round, rowsBetween, total } from "../../../../lib/dashboard-series-ledger";
import type { Ledger, PrintedRow, Scope } from "../../../../lib/dashboard-series-ledger";
import { periodKeyOf, periodOf } from "../../../../lib/dashboard-series-period";
import type { Measure } from "./options";

const MONTHS = 12;
const MONTH_COLUMNS = 3;
const EVIDENCE_CATEGORIES = 3;

export interface YearMonth {
    /** Whether the month holds at least one entry; a month with nothing logged is a gap, not a zero. */
    active: boolean;
    entries: number;
    income: number;
    key: string;
    /** What came in minus what went out. */
    net: number;
    spent: number;
}

export interface YearTableColumn {
    /** Average monthly spend over the active months this column covers. */
    average: number;
    from: string;
    income: number;
    key: string;
    kept: number;
    months: number;
    spent: number;
    to: string;
}

export interface YearTableTotals {
    average: number;
    income: number;
    kept: number;
    months: number;
    spent: number;
}

export interface YearTable {
    columns: YearTableColumn[];
    kind: "month" | "quarter";
    totals: YearTableTotals;
}

export interface FirstEntry {
    inYear: boolean;
    key: string;
}

export interface YearModel {
    averages: Record<Measure, number>;
    activeCount: number;
    entries: number;
    firstEntry: FirstEntry | null;
    months: YearMonth[];
    table: YearTable;
    year: string;
}

export interface MonthCategory {
    amount: number;
    id: string;
    label: string;
    share: number;
}

export interface MonthEntry extends PrintedRow {
    accountId: string | null;
    at: number;
    categoryId: string | null;
    day: string;
    id: string;
    installment: InstallmentPosition | null;
    key: string;
    note: string;
    topId: string;
}

export interface MonthEvidence {
    categories: MonthCategory[];
    entries: MonthEntry[];
    income: number;
    kept: number;
    key: string;
    period: ReturnType<typeof periodOf>;
    spent: number;
}

export type HeadlineFact =
    | { kind: "empty"; year: string }
    | {
          average: number;
          firstEntry: string | null;
          income: number;
          kept: number;
          kind: "partial";
          lastMonth: string;
          measure: Measure;
          months: number;
          rate: number | null;
          total: number;
      }
    | {
          average: number;
          income: number;
          kept: number;
          kind: "best";
          lastMonth: string;
          measure: Measure;
          month: string;
          selected: { key: string; value: number } | null;
          spent: number;
          total: number;
          value: number;
      };

export interface MonthPoint {
    index: number;
    key: string;
    value: number;
    /** Position in the plot from top (0) to bottom (100). */
    y: number;
}

export interface YearPlot {
    averageY: number;
    points: readonly (MonthPoint | null)[];
    segments: readonly (readonly MonthPoint[])[];
}

const YEAR_KEY = /^\d{4}$/;

/** The calendar year the Year tab shows, read from the shell's period span. */
export function yearOfSpan(key: string, today: string) {
    const year = key.slice(0, 4);
    return YEAR_KEY.test(year) ? year : today.slice(0, 4);
}

export function monthValue(month: YearMonth, measure: Measure) {
    if (measure === "kept") {
        return month.net;
    }
    if (measure === "income") {
        return month.income;
    }
    return month.spent;
}

function totalOf(totals: YearTableTotals, measure: Measure) {
    if (measure === "kept") {
        return totals.kept;
    }
    if (measure === "spent") {
        return totals.spent;
    }
    return totals.income;
}

const sumValues = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);

function monthOf(ledger: Ledger, scope: Scope, key: string): YearMonth {
    const period = periodOf(key, ledger.firstDayOfMonth);
    const last = ledger.today < period.to ? ledger.today : period.to;
    if (period.from > last) {
        return { active: false, entries: 0, income: 0, key, net: 0, spent: 0 };
    }
    const incomeRows = rowsBetween(ledger, scope, period.from, last, true);
    const spentRows = rowsBetween(ledger, scope, period.from, last, false);
    const entries = incomeRows.length + spentRows.length;
    if (entries === 0) {
        return { active: false, entries: 0, income: 0, key, net: 0, spent: 0 };
    }
    const income = total(ledger, incomeRows);
    const spent = total(ledger, spentRows);
    return { active: true, entries, income, key, net: round(ledger, income - spent), spent };
}

function columnOf(ledger: Ledger, key: string, months: readonly YearMonth[]): YearTableColumn {
    const income = round(ledger, sumValues(months.map((month) => month.income)));
    const spent = round(ledger, sumValues(months.map((month) => month.spent)));
    const [first] = months;
    const last = months.at(-1);
    return {
        average: months.length === 0 ? 0 : round(ledger, spent / months.length),
        from: first?.key ?? key,
        income,
        key,
        kept: round(ledger, income - spent),
        months: months.length,
        spent,
        to: last?.key ?? key,
    };
}

function tableOf(ledger: Ledger, active: readonly YearMonth[]): YearTable {
    if (active.length === 0) {
        return {
            columns: [],
            kind: "month",
            totals: { average: 0, income: 0, kept: 0, months: 0, spent: 0 },
        };
    }
    let kind: "month" | "quarter";
    let columns: YearTableColumn[];
    if (active.length <= MONTH_COLUMNS) {
        kind = "month";
        columns = active.map((month) => columnOf(ledger, month.key, [month]));
    } else {
        kind = "quarter";
        const groups = new Map<number, YearMonth[]>();
        for (const month of active) {
            const quarter = Math.floor((Number(month.key.slice(5, 7)) - 1) / 3);
            const group = groups.get(quarter);
            if (group) {
                group.push(month);
            } else {
                groups.set(quarter, [month]);
            }
        }
        columns = [...groups.entries()]
            .toSorted((a, b) => a[0] - b[0])
            .map(([quarter, months]) => {
                const year = months[0]?.key.slice(0, 4) ?? "";
                return columnOf(ledger, `${year}-Q${quarter + 1}`, months);
            });
    }
    const income = round(ledger, sumValues(columns.map((column) => column.income)));
    const spent = round(ledger, sumValues(columns.map((column) => column.spent)));
    return {
        columns,
        kind,
        totals: {
            average: round(ledger, spent / active.length),
            income,
            kept: round(ledger, income - spent),
            months: active.length,
            spent,
        },
    };
}

/** One calendar year of months: what came in, what went out and what stayed, with month or quarter columns. */
export function yearOf(ledger: Ledger, scope: Scope, year: string): YearModel {
    const keys = Array.from({ length: MONTHS }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
    const months = keys.map((key) => monthOf(ledger, scope, key));
    const active = months.filter((month) => month.active);
    const firstDay = ledger.rows
        .filter(inScope(scope))
        .reduce<string | null>((first, row) => (first === null || row.day < first ? row.day : first), null);
    const yearPeriod = periodOf(year, ledger.firstDayOfMonth);
    const firstEntry: FirstEntry | null =
        firstDay === null
            ? null
            : {
                  inYear: firstDay >= yearPeriod.from && firstDay <= yearPeriod.to,
                  key: periodKeyOf(firstDay, ledger.firstDayOfMonth),
              };
    const averages: Record<Measure, number> = {
        income: active.length === 0 ? 0 : round(ledger, sumValues(active.map((month) => month.income)) / active.length),
        kept: active.length === 0 ? 0 : round(ledger, sumValues(active.map((month) => month.net)) / active.length),
        spent: active.length === 0 ? 0 : round(ledger, sumValues(active.map((month) => month.spent)) / active.length),
    };
    return {
        activeCount: active.length,
        averages,
        entries: sumValues(months.map((month) => month.entries)),
        firstEntry,
        months,
        table: tableOf(ledger, active),
        year,
    };
}

/** The best month to lead with: most kept or earned, or the least spent. Ties go to the latest month. */
export function bestMonthOf(months: readonly YearMonth[], measure: Measure): YearMonth | null {
    let best: YearMonth | null = null;
    for (const month of months) {
        if (!month.active) {
            continue;
        }
        if (best === null) {
            best = month;
            continue;
        }
        const value = monthValue(month, measure);
        const bestValue = monthValue(best, measure);
        if (measure === "spent" ? value <= bestValue : value >= bestValue) {
            best = month;
        }
    }
    return best;
}

/** The best month or the short partial-year summary, with selection only when it differs from the best month. */
export function headlineOf(
    model: Pick<YearModel, "averages" | "entries" | "firstEntry" | "months" | "table" | "year">,
    measure: Measure,
    selectedKey: string | null
): HeadlineFact {
    const active = model.months.filter((month) => month.active);
    const last = active.at(-1);
    if (model.entries === 0 || active.length === 0 || last === undefined) {
        return { kind: "empty", year: model.year };
    }
    if (active.length <= MONTH_COLUMNS) {
        const { totals } = model.table;
        return {
            average: model.averages[measure],
            firstEntry: model.firstEntry?.inYear === true ? model.firstEntry.key : null,
            income: totals.income,
            kept: totals.kept,
            kind: "partial",
            lastMonth: last.key,
            measure,
            months: active.length,
            rate: totals.income > 0 ? totals.kept / totals.income : null,
            total: totalOf(totals, measure),
        };
    }
    const best = bestMonthOf(active, measure);
    if (best === null) {
        return { kind: "empty", year: model.year };
    }
    const selectedMonth = selectedKey === null ? null : (active.find((month) => month.key === selectedKey) ?? null);
    const { totals } = model.table;
    return {
        average: model.averages[measure],
        income: best.income,
        kept: best.net,
        kind: "best",
        lastMonth: last.key,
        measure,
        month: best.key,
        selected:
            selectedMonth !== null && selectedMonth.key !== best.key
                ? { key: selectedMonth.key, value: monthValue(selectedMonth, measure) }
                : null,
        spent: best.spent,
        total: totalOf(totals, measure),
        value: monthValue(best, measure),
    };
}

const PLOT_PAD = 10;

/** Plot points for active months only: missing months are gaps and break the line. */
export function plotOf(model: Pick<YearModel, "averages" | "months">, measure: Measure): YearPlot {
    const active = model.months.filter((month) => month.active);
    const values = active.map((month) => monthValue(month, measure));
    const low = Math.min(...values);
    const high = Math.max(...values);
    const span = values.length === 0 ? 0 : high - low;
    const yOf = (value: number) => (span === 0 ? 50 : PLOT_PAD + ((high - value) / span) * (100 - PLOT_PAD * 2));
    const points = model.months.map((month, index): MonthPoint | null => {
        if (!month.active) {
            return null;
        }
        const value = monthValue(month, measure);
        return { index, key: month.key, value, y: yOf(value) };
    });
    const segments: MonthPoint[][] = [];
    let current: MonthPoint[] = [];
    for (const point of points) {
        if (point === null) {
            if (current.length > 0) {
                segments.push(current);
                current = [];
            }
        } else {
            current.push(point);
        }
    }
    if (current.length > 0) {
        segments.push(current);
    }
    return {
        averageY: yOf(model.averages[measure]),
        points,
        segments,
    };
}

/** One active month read in full: totals, top spending categories and the entries the selected measure reads. */
export function monthEvidenceOf(ledger: Ledger, scope: Scope, key: string, measure: Measure): MonthEvidence {
    const period = periodOf(key, ledger.firstDayOfMonth);
    const last = ledger.today < period.to ? ledger.today : period.to;
    const incomeRows = rowsBetween(ledger, scope, period.from, last, true);
    const spentRows = rowsBetween(ledger, scope, period.from, last, false);
    const income = total(ledger, incomeRows);
    const spent = total(ledger, spentRows);
    const categories = categorySpend(ledger, period, scope)
        .slice(0, EVIDENCE_CATEGORIES)
        .map((category) => ({
            amount: category.value,
            id: category.id,
            label: category.label,
            share: category.share,
        }));
    let chosen = [...spentRows, ...incomeRows];
    if (measure === "spent") {
        chosen = [...spentRows];
    } else if (measure === "income") {
        chosen = [...incomeRows];
    }
    const entries = chosen
        .toSorted((a, b) => b.at - a.at || b.id.localeCompare(a.id))
        .map((row) => ({
            accountId: row.accountId,
            amount: row.amount,
            at: row.at,
            categoryId: row.categoryId,
            currency: row.currency,
            day: row.day,
            id: row.id,
            installment: row.installment,
            key: row.key,
            note: row.note,
            original: row.original,
            topId: row.topId,
            unvalued: row.unvalued,
        }));
    return {
        categories,
        entries,
        income,
        kept: round(ledger, income - spent),
        key,
        period,
        spent,
    };
}
