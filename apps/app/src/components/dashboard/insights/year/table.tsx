import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { periodKeyIn } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import { FIGURE } from "../parts";
import type { YearModel, YearTableColumn } from "./model";

const HEAD = "text-muted-foreground text-app-label h-[38px] px-0 py-0 align-middle font-medium whitespace-nowrap";
const CELL = "text-app-label h-[46px] px-0 py-0 align-middle text-app-ink whitespace-nowrap";
const ROW = "border-app-rule hover:bg-transparent border-t border-b-0";

interface MetricRow {
    id: string;
    label: string;
    total: number;
    values: readonly number[];
}

interface TableProps {
    incomeTracking: boolean;
    onSelect: (month: string) => void;
    selected: string | null;
    table: YearModel["table"];
}

function useColumnLabel() {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-year");
    const fmt = useInsightsFormat(ledger);
    return (column: YearTableColumn) => {
        const from = fmt.month(column.from);
        const to = fmt.month(column.to);
        return column.from === column.to ? from : copy.table.range({ from, to }).value;
    };
}

function useMetricRows(incomeTracking: boolean, table: YearModel["table"]): MetricRow[] {
    const copy = useIntlayer("dashboard-insights-year");
    const { columns, totals } = table;
    if (incomeTracking) {
        return [
            {
                id: "income",
                label: copy.table.income.value,
                total: totals.income,
                values: columns.map((column) => column.income),
            },
            {
                id: "spent",
                label: copy.table.spent.value,
                total: totals.spent,
                values: columns.map((column) => column.spent),
            },
            {
                id: "kept",
                label: copy.table.kept.value,
                total: totals.kept,
                values: columns.map((column) => column.kept),
            },
        ];
    }
    return [
        {
            id: "spent",
            label: copy.table.spent.value,
            total: totals.spent,
            values: columns.map((column) => column.spent),
        },
        {
            id: "average",
            label: copy.table.average.value,
            total: totals.average,
            values: columns.map((column) => column.average),
        },
    ];
}

function MonthButton({
    column,
    label,
    onSelect,
    selected,
}: {
    column: YearTableColumn;
    label: string;
    onSelect: (month: string) => void;
    selected: string | null;
}) {
    const on = selected === column.key;
    return (
        <button
            aria-pressed={on}
            className={cn(
                "focus-visible:outline-app-tint rounded-app-xs text-app-label -mx-1 px-1 py-0.5 font-medium outline-none focus-visible:outline-2 focus-visible:outline-offset-2",
                on ? "text-app-ink underline underline-offset-2" : "text-app-ink"
            )}
            data-inspected={on ? "true" : undefined}
            onClick={() => onSelect(column.key)}
            type="button"
        >
            {label}
        </button>
    );
}

function WideTable({
    caption,
    columnLabel,
    incomeTracking,
    onSelect,
    selected,
    table,
    year,
}: TableProps & { caption: string; columnLabel: (column: YearTableColumn) => string; year: string }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-year");
    const fmt = useInsightsFormat(ledger);
    const rows = useMetricRows(incomeTracking, table);
    const count = table.columns.length;
    const denom = 1.5 + count + 1.05;
    const selectable = table.kind === "month";
    return (
        <div className="border-app-rule border-b">
            <Table aria-label={copy.table.aria({ year }).value} className="w-full table-fixed border-collapse">
                <TableCaption className="sr-only">{caption}</TableCaption>
                <colgroup>
                    <col style={{ width: `${(1.5 / denom) * 100}%` }} />
                    {table.columns.map((column) => (
                        <col key={column.key} style={{ width: `${(1 / denom) * 100}%` }} />
                    ))}
                    <col style={{ width: `${(1.05 / denom) * 100}%` }} />
                </colgroup>
                <TableHeader className="border-0 [&_tr]:border-b-0">
                    <TableRow className={ROW}>
                        <TableHead className={cn(HEAD, "text-left")}>{caption}</TableHead>
                        {table.columns.map((column) => {
                            const label = columnLabel(column);
                            return (
                                <TableHead className={cn(HEAD, "text-right")} key={column.key}>
                                    {selectable ? (
                                        <MonthButton
                                            column={column}
                                            label={label}
                                            onSelect={onSelect}
                                            selected={selected}
                                        />
                                    ) : (
                                        label
                                    )}
                                </TableHead>
                            );
                        })}
                        <TableHead className={cn(HEAD, "text-right")}>{copy.table.total}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow className={ROW} key={row.id}>
                            <TableCell className={cn(CELL, "font-medium")}>{row.label}</TableCell>
                            {table.columns.map((column, index) => (
                                <TableCell className={cn(CELL, "text-right")} key={column.key}>
                                    <span className={FIGURE}>{fmt.whole(row.values[index] ?? 0)}</span>
                                </TableCell>
                            ))}
                            <TableCell className={cn(CELL, "text-right")}>
                                <span className={FIGURE}>{fmt.whole(row.total)}</span>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
}

function CompactTable({
    caption,
    columnLabel,
    incomeTracking,
    onSelect,
    selected,
    table,
    year,
}: TableProps & { caption: string; columnLabel: (column: YearTableColumn) => string; year: string }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-year");
    const fmt = useInsightsFormat(ledger);
    const { columns, totals } = table;
    const selectable = table.kind === "month";
    const metrics = incomeTracking
        ? [
              {
                  id: "income",
                  label: copy.table.income.value,
                  narrowHidden: true,
                  total: totals.income,
                  valueOf: (column: YearTableColumn) => column.income,
              },
              {
                  id: "spent",
                  label: copy.table.spent.value,
                  narrowHidden: false,
                  total: totals.spent,
                  valueOf: (column: YearTableColumn) => column.spent,
              },
              {
                  id: "kept",
                  label: copy.table.kept.value,
                  narrowHidden: false,
                  total: totals.kept,
                  valueOf: (column: YearTableColumn) => column.kept,
              },
          ]
        : [
              {
                  id: "spent",
                  label: copy.table.spent.value,
                  narrowHidden: false,
                  total: totals.spent,
                  valueOf: (column: YearTableColumn) => column.spent,
              },
              {
                  id: "average",
                  label: copy.table.average.value,
                  narrowHidden: false,
                  total: totals.average,
                  valueOf: (column: YearTableColumn) => column.average,
              },
          ];
    return (
        <div className="border-app-rule border-b">
            <Table aria-label={copy.table.aria({ year }).value}>
                <TableCaption className="sr-only">{caption}</TableCaption>
                <TableHeader className="border-0 [&_tr]:border-b-0">
                    <TableRow className={ROW}>
                        <TableHead className={cn(HEAD, "text-left")}>{copy.table.period}</TableHead>
                        {metrics.map((metric) => (
                            <TableHead
                                className={cn(HEAD, "text-right", metric.narrowHidden && "hidden @[440px]:table-cell")}
                                key={metric.id}
                            >
                                {metric.label}
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {columns.map((column) => {
                        const label = columnLabel(column);
                        return (
                            <TableRow className={ROW} key={column.key}>
                                <TableCell className={cn(CELL, "text-left", "font-medium")}>
                                    {selectable ? (
                                        <MonthButton
                                            column={column}
                                            label={label}
                                            onSelect={onSelect}
                                            selected={selected}
                                        />
                                    ) : (
                                        label
                                    )}
                                </TableCell>
                                {metrics.map((metric) => (
                                    <TableCell
                                        className={cn(
                                            CELL,
                                            "text-right",
                                            metric.narrowHidden && "hidden @[440px]:table-cell"
                                        )}
                                        key={metric.id}
                                    >
                                        <span className={FIGURE}>{fmt.whole(metric.valueOf(column))}</span>
                                    </TableCell>
                                ))}
                            </TableRow>
                        );
                    })}
                    <TableRow className={ROW} key="total">
                        <TableCell className={cn(CELL, "text-left", "font-semibold")}>{copy.table.total}</TableCell>
                        {metrics.map((metric) => (
                            <TableCell
                                className={cn(CELL, "text-right", metric.narrowHidden && "hidden @[440px]:table-cell")}
                                key={metric.id}
                            >
                                <span className={FIGURE}>{fmt.whole(metric.total)}</span>
                            </TableCell>
                        ))}
                    </TableRow>
                </TableBody>
            </Table>
        </div>
    );
}

/** The quarterly (or month-column) income, spent and kept table, reflowed by its container. */
export function YearTable({ incomeTracking, onSelect, selected, table, year }: TableProps & { year: string }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-year");
    const columnLabel = useColumnLabel();
    const currentYear = periodKeyIn("year", ledger.today, ledger);
    const caption = currentYear === year ? copy.table.toDate({ year }).value : year;
    const props = { columnLabel, incomeTracking, onSelect, selected, table, year };
    return (
        <section aria-label={copy.table.aria({ year }).value} className="mt-4 min-w-0">
            <div className="hidden @[820px]:block">
                <WideTable {...props} caption={caption} />
            </div>
            <div className="@[820px]:hidden">
                <CompactTable {...props} caption={caption} />
            </div>
        </section>
    );
}
