import { Table } from "panelui-web/table";

import { useNumberLocale } from "@/lib/exchange-locale";
import { wholePercentFormat } from "@/lib/percent-format";

import type { Report, ReportRow } from "./model";
import type { Dimension, Grouping } from "./options";
import type { Reading } from "./reading";

const HEAT_FLOOR = 6;
const HEAT_RANGE = 44;
const SMALL_CHANGE = 0.005;

const HEAD =
    "bg-app-fill text-muted-foreground h-9 px-3 text-app-caption font-medium whitespace-nowrap first:ps-4 last:pe-4";
// Under a phone width the table scrolls sideways, so the column that stays put gets an edge.
const PINNED = "sticky left-0 z-1 max-sm:border-e";
// The total's first cell stays put while the rest scrolls under it, so it needs a fill nothing shows through.
const TOTAL_FILL = "bg-app-band";
// Amounts keep one width across tables, so a figure never shifts the column beside it.
const AMOUNT = "min-w-18";
const CELL = `dash-figure px-3 py-2.5 text-app-body whitespace-nowrap first:ps-4 last:pe-4 ${AMOUNT}`;
// The name wraps instead of widening the table, and keeps its own edge while the amounts scroll.
const NAME =
    "px-3 py-2.5 text-app-body first:ps-4 min-w-28 max-w-32 sm:min-w-44 sm:max-w-60 whitespace-normal font-medium";

function heat(color: string | null, value: number, low: number, high: number) {
    if (color === null || high === low) {
        return undefined;
    }
    const share = Math.round(HEAT_FLOOR + ((value - low) / (high - low)) * HEAT_RANGE);
    return { background: `color-mix(in oklab, ${color} ${share}%, transparent)` };
}

function toneOf(change: number, measure: Report["measure"]) {
    if (Math.abs(change) < SMALL_CHANGE || measure === "count" || measure === "average") {
        return "";
    }
    const rising = change > 0;
    const good = measure === "spending" ? !rising : rising;
    return good ? "text-app-income" : "text-app-spend";
}

interface PivotProps {
    averages: boolean;
    grouping: Grouping;
    kind: Dimension;
    report: Report;
    /** Print splits wide tables without changing the report-wide heat scale, averages or date labels. */
    slice?: { offset: number; end: number };
    words: Reading;
}

export function Pivot({ averages, grouping, kind, report, slice, words }: PivotProps) {
    const { copy } = words;
    const signed = wholePercentFormat(useNumberLocale(), "exceptZero");
    const percent = (change: number) => signed(Math.abs(change) < SMALL_CHANGE ? 0 : change);
    const { columns, measure, rows, totals } = report;
    const visible = slice ? columns.slice(slice.offset, slice.end) : columns;
    const compare = averages && totals.change !== null;
    const last = columns.at(-1);
    const show = (value: number) => words.measureValue(measure, value);
    const cells = (row: ReportRow, tinted: boolean) => {
        const low = Math.min(...row.values);
        const high = Math.max(...row.values);
        const values = slice ? row.values.slice(slice.offset, slice.end) : row.values;
        return values.map((value, index) => (
            <Table.Cell
                align="end"
                className={CELL}
                key={visible[index]?.key ?? index}
                style={tinted ? heat(row.label.color, value, low, high) : undefined}
            >
                {show(value)}
            </Table.Cell>
        ));
    };
    const trailing = (row: ReportRow, strong: boolean) =>
        averages && grouping !== "none" ? (
            <>
                <Table.Cell align="end" className={`${CELL} ${strong ? "" : "text-muted-foreground"}`}>
                    {show(row.average)}
                </Table.Cell>
                {compare ? (
                    <Table.Cell
                        align="end"
                        className={`${CELL} ${strong ? "font-semibold" : ""} ${row.change === null ? "text-muted-foreground" : toneOf(row.change, measure)}`}
                    >
                        {row.change === null ? "–" : percent(row.change)}
                    </Table.Cell>
                ) : null}
            </>
        ) : null;
    return (
        <Table className="w-full" containerClassName="app-rise-in overflow-x-auto" maxHeight="none">
            <Table.Header>
                <Table.Row>
                    <Table.Head className={`${HEAD} ${PINNED}`}>{copy.dimensions[kind]}</Table.Head>
                    {visible.map((column) => (
                        <Table.Head align="end" className={`${HEAD} ${AMOUNT} dash-figure`} key={column.key}>
                            {words.columnName(grouping, column, columns)}
                        </Table.Head>
                    ))}
                    {averages && grouping !== "none" ? (
                        <>
                            <Table.Head align="end" className={`${HEAD} ${AMOUNT}`}>
                                {copy.table.average}
                            </Table.Head>
                            {compare && last ? (
                                <Table.Head align="end" className={`${HEAD} ${AMOUNT}`}>
                                    {copy.table.versus({ column: words.columnName(grouping, last, columns) })}
                                </Table.Head>
                            ) : null}
                        </>
                    ) : null}
                </Table.Row>
            </Table.Header>
            <Table.Body>
                {rows.map((row) => (
                    <Table.Row className="hover:bg-muted/40" key={row.label.id}>
                        <Table.Cell className={`${NAME} bg-app-bg ${PINNED}`}>
                            <span className="flex items-start gap-2.25">
                                <span
                                    aria-hidden
                                    className="mt-1.5 size-2 shrink-0 rounded-full"
                                    style={{ background: row.label.color ?? "currentColor" }}
                                />
                                <span className="min-w-0 wrap-anywhere">{words.rowName(row.label, kind)}</span>
                            </span>
                        </Table.Cell>
                        {cells(row, columns.length > 1)}
                        {trailing(row, false)}
                    </Table.Row>
                ))}
                <Table.Row className={`${TOTAL_FILL} font-semibold`}>
                    <Table.Cell className={`${NAME} ${TOTAL_FILL} ${PINNED}`}>{copy.table.total}</Table.Cell>
                    {cells(totals, false)}
                    {trailing(totals, true)}
                </Table.Row>
            </Table.Body>
        </Table>
    );
}
