import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useNumberLocale } from "@/lib/exchange-locale";
import { wholePercentFormat } from "@/lib/percent-format";
import { cn } from "@/lib/utils";

import { stepStyle } from "../parts";
import type { Report, ReportRow } from "./model";
import type { Dimension, Grouping } from "./options";
import type { Reading } from "./reading";
import type { ReportSelection } from "./selection";

const SMALL_CHANGE = 0.005;

const HEAD =
    "text-muted-foreground bg-app-bg h-auto min-h-9 px-2 text-app-label font-normal whitespace-nowrap first:ps-0 last:pe-0 max-sm:min-h-8 max-sm:px-1 max-sm:text-app-caption";
// Under a phone width the table scrolls sideways, so the column that stays put gets an edge.
const PINNED = "sticky left-0 z-1 max-sm:border-e max-sm:border-app-rule";
const HEAD_PINNED = `${PINNED} bg-app-bg`;
const NAME_PINNED = `${PINNED} bg-app-bg`;
// Amounts keep one width across tables, so a figure never shifts the column beside it.
const AMOUNT = "min-w-18 text-end max-sm:min-w-14";
const CELL = `dash-figure px-2 py-0 text-app-label whitespace-nowrap max-sm:px-1 max-sm:text-app-caption ${AMOUNT}`;
// The name wraps instead of widening the table, and keeps its own edge while the amounts scroll.
const NAME =
    "px-2 py-0 text-app-label first:ps-0 min-w-28 max-w-32 whitespace-normal font-medium max-sm:text-app-caption sm:min-w-44 sm:max-w-60";

function toneOf(change: number, measure: Report["measure"]) {
    if (Math.abs(change) < SMALL_CHANGE || measure === "count" || measure === "average") {
        return "";
    }
    const rising = change > 0;
    const good = measure === "spending" ? !rising : rising;
    return good ? "text-app-income" : "text-app-spend";
}

function Dot({ color }: { color: string }) {
    return <span aria-hidden className="inline-block size-[9px] shrink-0 rounded-full" style={{ background: color }} />;
}

interface PivotCellProps {
    ariaLabel?: string;
    children: ReactNode;
    className?: string;
    columnKey?: string | null;
    onSelect?: (selection: ReportSelection) => void;
    pressed?: boolean;
    rowId?: string;
    selected?: boolean;
}

function PivotCell({
    ariaLabel,
    children,
    className,
    columnKey,
    onSelect,
    pressed = false,
    rowId,
    selected = false,
}: PivotCellProps) {
    if (onSelect === undefined || rowId === undefined) {
        return <TableCell className={className}>{children}</TableCell>;
    }
    return (
        <TableCell className={cn(className, "p-0")}>
            <Button
                aria-label={ariaLabel}
                aria-pressed={pressed}
                className={cn(
                    "dash-figure text-app-label max-sm:text-app-caption h-8 w-full justify-end px-2 font-normal tabular-nums max-sm:h-7 max-sm:px-1",
                    selected && "bg-app-fill shadow-[inset_0_0_0_1px_var(--color-app-ink)]"
                )}
                data-inspected={selected ? "true" : undefined}
                onClick={() => onSelect({ columnKey: columnKey ?? null, rowId })}
                type="button"
                variant="ghost"
            >
                {children}
            </Button>
        </TableCell>
    );
}

interface PivotProps {
    averages: boolean;
    grouping: Grouping;
    kind: Dimension;
    onSelect?: (selection: ReportSelection) => void;
    report: Report;
    /** Print splits wide tables without changing the report-wide heat scale, averages or date labels. */
    slice?: { offset: number; end: number };
    selected?: ReportSelection | null;
    words: Reading;
}

export function Pivot({ averages, grouping, kind, onSelect, report, selected, slice, words }: PivotProps) {
    const { copy } = words;
    const signed = wholePercentFormat(useNumberLocale(), "exceptZero");
    const percent = (change: number) => signed(Math.abs(change) < SMALL_CHANGE ? 0 : change);
    const { columns, measure, rows, totals } = report;
    const visible = slice ? columns.slice(slice.offset, slice.end) : columns;
    const compare = averages && totals.change !== null;
    const last = columns.at(-1);
    const grouped = grouping !== "none";
    const showTotal = grouped && (!slice || slice.end >= columns.length);
    const showAverage = averages && grouped;
    const showVersus = compare && last !== undefined;
    const show = (value: number) => words.measureValue(measure, value);
    const isSelected = (rowId: string, columnKey: string | null) =>
        selected?.rowId === rowId && selected.columnKey === columnKey;
    const cells = (row: ReportRow, strong: boolean, totalRow: boolean) => {
        const values = slice ? row.values.slice(slice.offset, slice.end) : row.values;
        return values.map((value, index) => {
            const column = visible[index];
            const columnKey = column?.key ?? null;
            const rowId = totalRow ? "total" : row.label.id;
            const on = isSelected(rowId, columnKey);
            return (
                <PivotCell
                    ariaLabel={
                        column === undefined
                            ? undefined
                            : `${totalRow ? copy.table.total.value : words.rowName(row.label, kind)}, ${words.columnName(grouping, column, columns)}, ${show(value)}`
                    }
                    className={cn(CELL, strong ? "font-semibold" : "")}
                    columnKey={columnKey}
                    key={columnKey ?? index}
                    onSelect={onSelect}
                    pressed={on}
                    rowId={rowId}
                    selected={on}
                >
                    {show(value)}
                </PivotCell>
            );
        });
    };
    const trailing = (row: ReportRow, strong: boolean, totalRow: boolean) => {
        const rowId = totalRow ? "total" : row.label.id;
        const totalOn = isSelected(rowId, null);
        return (
            <>
                {showTotal ? (
                    <PivotCell
                        ariaLabel={`${totalRow ? copy.table.total.value : words.rowName(row.label, kind)}, ${copy.table.total.value}, ${show(row.total)}`}
                        className={cn(CELL, strong ? "font-semibold" : "")}
                        columnKey={null}
                        onSelect={onSelect}
                        pressed={totalOn}
                        rowId={rowId}
                        selected={totalOn}
                    >
                        {show(row.total)}
                    </PivotCell>
                ) : null}
                {showAverage ? (
                    <PivotCell className={cn(CELL, strong ? "" : "text-muted-foreground")} onSelect={onSelect}>
                        {show(row.average)}
                    </PivotCell>
                ) : null}
                {showVersus ? (
                    <TableCell
                        className={cn(
                            CELL,
                            strong ? "font-semibold" : "",
                            row.change === null ? "text-muted-foreground" : toneOf(row.change, measure)
                        )}
                    >
                        {row.change === null ? "-" : percent(row.change)}
                    </TableCell>
                ) : null}
            </>
        );
    };
    const headCell = (children: ReactNode, key: string, className?: string) => (
        <TableHead className={cn(HEAD, AMOUNT, className)} key={key}>
            {children}
        </TableHead>
    );
    return (
        <div className="min-w-0">
            <Table className="w-full">
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className={cn(HEAD, HEAD_PINNED)}>{copy.dimensions[kind]}</TableHead>
                        {visible.map((column) => headCell(words.columnName(grouping, column, columns), column.key))}
                        {showTotal ? headCell(copy.table.total, "total") : null}
                        {showAverage ? headCell(copy.table.average, "average") : null}
                        {showVersus && last
                            ? headCell(
                                  copy.table.versus({ column: words.columnName(grouping, last, columns) }),
                                  "versus"
                              )
                            : null}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row, index) => (
                        <TableRow
                            className="hover:bg-app-hover border-app-rule border-t border-b-0"
                            data-report="row"
                            key={row.label.id}
                            style={stepStyle(index)}
                        >
                            <TableCell className={cn(NAME, NAME_PINNED)}>
                                <span className="flex items-start gap-2">
                                    <span className="mt-1.5 flex">
                                        <Dot color={row.label.color ?? "currentColor"} />
                                    </span>
                                    <span className="min-w-0 wrap-anywhere">{words.rowName(row.label, kind)}</span>
                                </span>
                            </TableCell>
                            {cells(row, false, false)}
                            {trailing(row, false, false)}
                        </TableRow>
                    ))}
                    <TableRow className="border-app-rule border-t border-b-0 hover:bg-transparent">
                        <TableCell className={cn(NAME, NAME_PINNED, "font-semibold")}>{copy.table.total}</TableCell>
                        {cells(totals, true, true)}
                        {trailing(totals, true, true)}
                    </TableRow>
                </TableBody>
            </Table>
        </div>
    );
}
