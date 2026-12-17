import { UNCATEGORIZED_ID, round } from "../../../../lib/dashboard-series-ledger";
import type { Ledger, LedgerRow, Scope } from "../../../../lib/dashboard-series-ledger";
import { periodKeyIn, periodKindOf } from "../../../../lib/dashboard-series-period";
import type { Period } from "../../../../lib/dashboard-series-period";
import type { TagBooks } from "../reports/model";
import {
    firstDayOf,
    flowsOf,
    groupFlows,
    keyerFor,
    priorColumnsOf,
    selectionFlows,
    spanColumnsOf,
    splitByTag,
    UNTAGGED_ID,
} from "./model";
import type { Group } from "./model";
import type { Dimension, Metric } from "./options";

export const RANK_COLUMNS = 5;
export const RANK_VISIBLE = 7;
export const USUAL_COLUMNS = 3;

export interface RankQuery {
    category: string | null;
    dimension: Dimension;
    metric: Metric;
}

export interface RankSeries {
    categoryId: string;
    id: string;
    latestAmount: number | null;
    latestRank: number | null;
    name: string;
    parent: string | null;
    ranks: (number | null)[];
    usual: number | null;
    values: (number | null)[];
    versus: number | null;
}

export interface RankChart {
    columns: Period[];
    counts: number[];
    maxRank: number;
    remaining: RankSeries[];
    series: RankSeries[];
    singlePeriod: boolean;
    totals: number[];
    visible: RankSeries[];
}

interface ColumnBuild {
    cells: Map<string, { amount: number; group: Group }>;
    count: number;
    total: number;
}

interface RankedColumn extends ColumnBuild {
    order: string[];
    ranks: Map<string, number>;
}

const sumFlows = (ledger: Pick<Ledger, "currency">, flows: readonly { value: number }[]) =>
    round(
        ledger,
        flows.reduce((all, flow) => all + flow.value, 0)
    );

function chartColumns(ledger: Ledger, span: Period): Period[] {
    const kind = periodKindOf(span.key);
    if (kind === null) {
        return [span];
    }
    const earliest = periodKeyIn(kind, firstDayOf(ledger), ledger);
    return spanColumnsOf(ledger, span, RANK_COLUMNS).filter(
        (column) => column.key >= earliest && column.key <= span.key
    );
}

function columnOf(
    ledger: Ledger,
    scope: Scope,
    query: RankQuery,
    tags: TagBooks,
    keyOf: ReturnType<typeof keyerFor>,
    column: Period
): ColumnBuild {
    const last = ledger.today < column.to ? ledger.today : column.to;
    if (column.from > last) {
        return { cells: new Map(), count: 0, total: 0 };
    }
    if (query.dimension === "tag") {
        const flows = flowsOf(ledger, scope, query.metric, column.from, last, query.category);
        const split = splitByTag(ledger, flows, tags);
        const cells = new Map<string, { amount: number; group: Group }>(
            split.groups.map((group) => [group.id, { amount: group.amount, group }])
        );
        if (split.untagged.length > 0) {
            cells.set(UNTAGGED_ID, {
                amount: sumFlows(ledger, split.untagged),
                group: {
                    amount: sumFlows(ledger, split.untagged),
                    categoryId: UNCATEGORIZED_ID,
                    color: "",
                    count: new Set(split.untagged.map(({ row }) => row.id)).size,
                    id: UNTAGGED_ID,
                    name: "",
                    parent: null,
                },
            });
        }
        return {
            cells,
            count: new Set(flows.map(({ row }) => row.id)).size,
            total: sumFlows(ledger, flows),
        };
    }
    const flows = flowsOf(
        ledger,
        scope,
        query.metric,
        column.from,
        last,
        query.category,
        query.dimension !== "merchant"
    );
    const groups = groupFlows(ledger, flows, keyOf);
    return {
        cells: new Map(groups.map((group) => [group.id, { amount: group.amount, group }])),
        count: new Set(flows.map(({ row }) => row.id)).size,
        total: sumFlows(ledger, flows),
    };
}

function rankColumns(columns: readonly ColumnBuild[], metric: Metric): RankedColumn[] {
    const score = (amount: number) => (metric === "income" ? Math.abs(amount) : amount);
    let previous = new Map<string, number>();
    return columns.map((column) => {
        const items = [...column.cells.values()].toSorted((a, b) => {
            const size = score(b.amount) - score(a.amount);
            if (size !== 0) {
                return size;
            }
            const pa = previous.get(a.group.id) ?? Number.POSITIVE_INFINITY;
            const pb = previous.get(b.group.id) ?? Number.POSITIVE_INFINITY;
            return pa === pb ? a.group.id.localeCompare(b.group.id) : pa - pb;
        });
        const ranks = new Map<string, number>();
        let rank = 0;
        let lastSize = Number.NaN;
        for (const [index, cell] of items.entries()) {
            const size = score(cell.amount);
            if (index === 0 || size !== lastSize) {
                rank = index + 1;
                lastSize = size;
            }
            ranks.set(cell.group.id, rank);
        }
        previous = new Map(items.map((cell, index) => [cell.group.id, index]));
        return { ...column, order: items.map((cell) => cell.group.id), ranks };
    });
}

const emptyChart = (): RankChart => ({
    columns: [],
    counts: [],
    maxRank: 1,
    remaining: [],
    series: [],
    singlePeriod: false,
    totals: [],
    visible: [],
});

/** Category competition ranks across the last five periods with data, folded after seven. */
export function rankChartOf(
    ledger: Ledger,
    scope: Scope,
    span: Period,
    query: RankQuery & { selected?: string | null },
    tags: TagBooks
): RankChart {
    const keyOf = keyerFor(ledger, query.dimension === "tag" ? "category" : query.dimension);
    const allColumns = chartColumns(ledger, span);
    const builtAll = allColumns.map((column) => columnOf(ledger, scope, query, tags, keyOf, column));
    const first = builtAll.findIndex((column) => column.count > 0);
    if (first === -1) {
        return emptyChart();
    }
    const last = builtAll.findLastIndex((column) => column.count > 0);
    const columns = allColumns.slice(first, last + 1);
    const built = rankColumns(builtAll.slice(first, last + 1), query.metric);
    const count = columns.length;

    const byId = new Map<string, RankSeries>();
    for (const [index, column] of built.entries()) {
        for (const [id, cell] of column.cells) {
            let series = byId.get(id);
            if (series === undefined) {
                series = {
                    categoryId: cell.group.categoryId,
                    id,
                    latestAmount: null,
                    latestRank: null,
                    name: cell.group.name,
                    parent: cell.group.parent,
                    ranks: Array.from({ length: count }, () => null),
                    usual: null,
                    values: Array.from({ length: count }, () => null),
                    versus: null,
                };
                byId.set(id, series);
            } else {
                series.categoryId = cell.group.categoryId;
                series.name = cell.group.name;
                series.parent = cell.group.parent;
            }
            series.values[index] = round(ledger, cell.amount);
            series.ranks[index] = column.ranks.get(id) ?? null;
        }
    }

    const priorColumns = priorColumnsOf(ledger, span, USUAL_COLUMNS);
    const usualValid = !priorColumns.some((column) => column.from < firstDayOf(ledger));
    const priorBuilt = usualValid
        ? priorColumns.map((column) => columnOf(ledger, scope, query, tags, keyOf, column))
        : [];

    for (const series of byId.values()) {
        series.latestAmount = series.values.at(-1) ?? null;
        series.latestRank = series.ranks.at(-1) ?? null;
        if (!usualValid) {
            continue;
        }
        const sum = priorBuilt.reduce((all, column) => all + (column.cells.get(series.id)?.amount ?? 0), 0);
        const usual = round(ledger, sum / USUAL_COLUMNS);
        series.usual = usual;
        series.versus = series.latestAmount === null ? null : round(ledger, series.latestAmount - usual);
    }

    const latestOrder = built.at(-1)?.order ?? [];
    const latestIndex = new Map(latestOrder.map((id, index) => [id, index]));
    const lastKnown = (series: RankSeries) => {
        for (let index = count - 1; index >= 0; index -= 1) {
            const rank = series.ranks[index];
            if (rank !== null && rank !== undefined) {
                return { column: index, rank };
            }
        }
        return null;
    };
    const series = [...byId.values()].toSorted((a, b) => {
        const ai = latestIndex.get(a.id) ?? Number.POSITIVE_INFINITY;
        const bi = latestIndex.get(b.id) ?? Number.POSITIVE_INFINITY;
        if (ai !== bi) {
            return ai - bi;
        }
        const al = lastKnown(a);
        const bl = lastKnown(b);
        if (al !== null && bl !== null) {
            if (al.rank !== bl.rank) {
                return al.rank - bl.rank;
            }
            if (al.column !== bl.column) {
                return bl.column - al.column;
            }
        }
        return a.id.localeCompare(b.id);
    });

    let visible = series.filter((each) => each.latestRank !== null).slice(0, RANK_VISIBLE);
    const pickedId = query.selected ?? null;
    if (pickedId !== null && !visible.some((each) => each.id === pickedId)) {
        const picked = series.find((each) => each.id === pickedId);
        if (picked !== undefined) {
            visible =
                visible.length >= RANK_VISIBLE ? [...visible.slice(0, RANK_VISIBLE - 1), picked] : [...visible, picked];
        }
    }
    const visibleIds = new Set(visible.map((each) => each.id));
    const remaining = series.filter((each) => !visibleIds.has(each.id));
    const maxRank = visible.reduce<number>(
        (top, each) => each.ranks.reduce<number>((inner, rank) => (rank !== null && rank > inner ? rank : inner), top),
        1
    );

    return {
        columns,
        counts: built.map((column) => column.count),
        maxRank,
        remaining,
        series,
        singlePeriod: count === 1,
        totals: built.map((column) => column.total),
        visible,
    };
}

export type RankHeadline =
    | {
          amount: number;
          kind: "single";
          leader: RankSeries;
          period: Period;
      }
    | {
          amount: number;
          kind: "tie";
          names: RankSeries[];
          next: { rank: number; series: RankSeries } | null;
          rank: number;
      }
    | {
          delta: number;
          from: { period: Period; rank: number };
          kind: "mover";
          series: RankSeries;
          to: { period: Period; rank: number };
      }
    | { kind: "steady"; since: Period };

function latestSeriesOf(chart: RankChart): RankSeries[] {
    return chart.series.filter((each) => each.latestRank !== null);
}

/** The sentence the section leads with, picked from the ranks the chart shows. */
export function headlineOf(chart: RankChart): RankHeadline | null {
    const latest = latestSeriesOf(chart);
    const { columns } = chart;
    if (latest.length === 0 || columns.length === 0) {
        return null;
    }
    const latestPeriod = columns.at(-1);
    const [firstPeriod] = columns;
    if (latestPeriod === undefined || firstPeriod === undefined) {
        return null;
    }

    const tied = Map.groupBy(
        latest.filter((each) => each.latestRank !== null),
        (each) => each.latestRank ?? 0
    );
    const [tie] = [...tied.entries()].filter(([, members]) => members.length >= 2).toSorted((a, b) => a[0] - b[0]);
    if (tie !== undefined) {
        const [rank, members] = tie;
        const next = latest.find((each) => (each.latestRank ?? 0) > rank) ?? null;
        return {
            amount: members[0]?.latestAmount ?? 0,
            kind: "tie",
            names: members,
            next: next === null ? null : { rank: next.latestRank ?? 0, series: next },
            rank,
        };
    }

    if (chart.singlePeriod) {
        const [leader] = latest;
        if (leader === undefined) {
            return null;
        }
        return {
            amount: leader.latestAmount ?? 0,
            kind: "single",
            leader,
            period: latestPeriod,
        };
    }

    let mover: Extract<RankHeadline, { kind: "mover" }> | null = null;
    for (const series of latest) {
        const firstIndex = series.ranks.findIndex((rank) => rank !== null);
        if (firstIndex === -1 || firstIndex >= columns.length - 1) {
            continue;
        }
        const fromRank = series.ranks[firstIndex];
        const toRank = series.latestRank;
        const fromPeriod = columns[firstIndex];
        if (fromRank === null || fromRank === undefined || toRank === null || fromPeriod === undefined) {
            continue;
        }
        const delta = fromRank - toRank;
        if (delta === 0) {
            continue;
        }
        const candidate: Extract<RankHeadline, { kind: "mover" }> = {
            delta,
            from: { period: fromPeriod, rank: fromRank },
            kind: "mover",
            series,
            to: { period: latestPeriod, rank: toRank },
        };
        if (
            mover === null ||
            Math.abs(delta) > Math.abs(mover.delta) ||
            (Math.abs(delta) === Math.abs(mover.delta) && series.id < mover.series.id)
        ) {
            mover = candidate;
        }
    }
    if (mover !== null) {
        return mover;
    }
    return { kind: "steady", since: firstPeriod };
}

export function focusIdOf(chart: RankChart, headline: RankHeadline | null): string | null {
    if (headline !== null) {
        if (headline.kind === "single") {
            return headline.leader.id;
        }
        if (headline.kind === "tie") {
            return headline.names[0]?.id ?? null;
        }
        if (headline.kind === "mover") {
            return headline.series.id;
        }
    }
    return latestSeriesOf(chart)[0]?.id ?? chart.series[0]?.id ?? null;
}

export interface SubRow {
    categoryId: string;
    id: string;
    name: string;
    parent: string | null;
    usual: number | null;
    values: (number | null)[];
    versus: number | null;
}

const subKeyOf = (row: LedgerRow) => row.categoryId ?? UNCATEGORIZED_ID;

const subSumOf = (row: SubRow) => row.values.reduce<number>((all, value) => all + Math.abs(value ?? 0), 0);

function subMetaOf(ledger: Ledger, row: LedgerRow) {
    const names = new Map(ledger.books.categories.map((each) => [each.localId, each.name]));
    const top = ledger.categories.get(row.topId);
    const topName = top?.name ?? names.get(row.topId) ?? "";
    const own = names.get(row.categoryId ?? UNCATEGORIZED_ID);
    return {
        categoryId: row.topId,
        id: subKeyOf(row),
        name: own ?? topName,
        parent: row.parentId === null ? null : topName,
    };
}

/** The selected group's subcategories across the chart's periods, with their usual comparison. */
export function subcategoriesOf(
    ledger: Ledger,
    scope: Scope,
    span: Period,
    query: RankQuery,
    tags: TagBooks,
    selectedId: string,
    columns: readonly Period[]
): SubRow[] {
    const rows = new Map<
        string,
        { categoryId: string; id: string; name: string; parent: string | null; values: (number | null)[] }
    >();
    for (const [index, column] of columns.entries()) {
        const last = ledger.today < column.to ? ledger.today : column.to;
        if (column.from > last) {
            continue;
        }
        const flows = selectionFlows(ledger, scope, column.from, last, query, tags, selectedId);
        const grouped = Map.groupBy(flows, ({ row }) => subKeyOf(row));
        for (const [id, members] of grouped) {
            const [first] = members;
            if (first === undefined) {
                continue;
            }
            const meta = subMetaOf(ledger, first.row);
            let entry = rows.get(id);
            if (entry === undefined) {
                entry = { ...meta, values: Array.from({ length: columns.length }, () => null) };
                rows.set(id, entry);
            }
            entry.values[index] = sumFlows(ledger, members);
        }
    }
    const priorColumns = priorColumnsOf(ledger, span, USUAL_COLUMNS);
    const usualValid = !priorColumns.some((column) => column.from < firstDayOf(ledger));
    const priorTotals = new Map<string, number>();
    if (usualValid) {
        for (const column of priorColumns) {
            const last = ledger.today < column.to ? ledger.today : column.to;
            if (column.from > last) {
                continue;
            }
            const flows = selectionFlows(ledger, scope, column.from, last, query, tags, selectedId);
            const grouped = Map.groupBy(flows, ({ row }) => subKeyOf(row));
            for (const [id, members] of grouped) {
                priorTotals.set(id, (priorTotals.get(id) ?? 0) + sumFlows(ledger, members));
            }
        }
    }
    return [...rows.values()]
        .map((entry): SubRow => {
            const latest = entry.values.at(-1) ?? null;
            const usual = usualValid ? round(ledger, (priorTotals.get(entry.id) ?? 0) / USUAL_COLUMNS) : null;
            return {
                ...entry,
                usual,
                versus: usual === null || latest === null ? null : round(ledger, latest - usual),
            };
        })
        .toSorted((a, b) => {
            const latest = Math.abs(b.values.at(-1) ?? 0) - Math.abs(a.values.at(-1) ?? 0);
            if (latest !== 0) {
                return latest;
            }
            return subSumOf(b) - subSumOf(a) || a.name.localeCompare(b.name);
        });
}
