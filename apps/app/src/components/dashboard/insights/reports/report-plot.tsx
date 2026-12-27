import { Button } from "@/components/ui/button";
import { ChartHighlight, useChartSize } from "@/components/ui/chart-motion";

import { distinctColors } from "./model";
import type { Report } from "./model";
import type { Dimension, Grouping } from "./options";
import type { Reading } from "./reading";
import { matches, selectionOf } from "./selection";
import type { ReportSelection } from "./selection";

/** The measure sets the one colour a single series wears; categories keep their own. */
function seriesColor(measure: Report["measure"]) {
    switch (measure) {
        case "spending": {
            return "var(--color-app-trace)";
        }
        case "income": {
            return "var(--color-app-income)";
        }
        case "net": {
            return "var(--color-app-kept)";
        }
        default: {
            return "var(--color-app-worth)";
        }
    }
}

interface SegmentProps {
    ariaLabel: string;
    color: string;
    onSelect: (() => void) | undefined;
    selected: boolean;
    /** Names the rows in the column. Only the same rows add up to the whole while they travel. */
    stack: string;
    width: number;
}

function Segment({ ariaLabel, color, onSelect, selected, stack, width }: SegmentProps) {
    const ref = useChartSize<HTMLButtonElement>(Math.max(width, 0), "width", "%", { plotOf: () => stack });
    const style = { background: color, width: `${Math.max(width, 0)}%` };
    if (onSelect === undefined) {
        return <span aria-hidden className="block h-6 flex-none @2xl:h-8" style={style} />;
    }
    return (
        <Button
            aria-label={ariaLabel}
            aria-pressed={selected}
            className="focus-visible:outline-app-tint relative z-0 block h-6 min-w-0 flex-none cursor-pointer rounded-none border-0 p-0 outline-none hover:bg-transparent focus-visible:z-1 focus-visible:outline-2 focus-visible:outline-offset-2 @2xl:h-8"
            data-inspected={selected ? "true" : undefined}
            data-report="bar"
            onClick={onSelect}
            ref={ref}
            style={style}
            type="button"
            variant="ghost"
        />
    );
}

/** One column's rows as shares of the money it draws. Rows below zero have no length to show. */
function segmentsOf(rows: Report["rows"], columnIndex: number) {
    const drawn = rows.reduce((sum, row) => sum + Math.max(row.values[columnIndex] ?? 0, 0), 0);
    return rows.flatMap((row, rowIndex) => {
        const value = row.values[columnIndex] ?? 0;
        return value > 0 ? [{ row, rowIndex, share: value / drawn, value }] : [];
    });
}

export interface ReportPlotProps {
    grouping: Grouping;
    kind: Dimension;
    label: string;
    onSelect?: (selection: ReportSelection) => void;
    report: Report;
    selected?: ReportSelection | null;
    words: Reading;
}

/** Horizontal stacked bars per period: the same geometry on every screen width and print preview. */
export function ReportPlot({ grouping, kind, label, onSelect, report, selected, words }: ReportPlotProps) {
    const { columns, measure, rows, totals } = report;
    const grouped = measure !== "net" && measure !== "average";
    const categoryRows = kind === "category" || kind === "subcategory";
    let colors: readonly (string | null)[] = [];
    if (grouped) {
        colors = categoryRows ? rows.map((row) => row.label.color) : distinctColors(rows.map((row) => row.label.color));
    }
    const maxSingle = grouped ? 0 : Math.max(...totals.values.map((value) => Math.abs(value)), 0);
    const hasBars = grouped || rows.length > 0;
    return (
        <figure aria-label={label} className="m-0 min-w-0">
            <div className="border-app-rule relative flex flex-col border-b">
                <ChartHighlight
                    active={selected ? JSON.stringify(selected) : null}
                    className="outline-app-ink z-10 outline-2 outline-offset-2"
                    layout={report}
                />
                {hasBars ? null : (
                    <div className="text-muted-foreground text-app-label py-6 text-center">
                        {words.copy.noData.title}
                    </div>
                )}
                {columns.map((column, columnIndex) => {
                    const total = totals.values[columnIndex] ?? 0;
                    const columnName = words.columnName(grouping, column, columns);
                    const totalLabel = words.measureValue(measure, total);
                    const segments = grouped
                        ? segmentsOf(rows, columnIndex).map(({ row, rowIndex, share, value }) => ({
                              ariaLabel: `${words.rowName(row.label, kind)}, ${columnName}, ${words.measureValue(measure, value)}`,
                              color: colors[rowIndex] ?? "var(--chart-1)",
                              key: `${row.label.special ?? "row"}:${row.label.id}`,
                              selection: selectionOf(row, column.key),
                              width: share * 100,
                          }))
                        : [
                              {
                                  ariaLabel: `${words.title({ columns: grouping, rows: kind })}, ${columnName}, ${totalLabel}`,
                                  color: seriesColor(measure),
                                  key: "total",
                                  selection: { columnKey: column.key, kind: "total" } satisfies ReportSelection,
                                  width: maxSingle === 0 ? 0 : (Math.abs(total) / maxSingle) * 100,
                              },
                          ];
                    const stack = segments.map(({ key }) => key).join(" ");
                    const chosen = segments.findIndex((segment) => matches(selected ?? null, segment.selection));
                    return (
                        <div
                            className="border-app-rule grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t py-3 first:border-t-0 max-md:gap-2.5 max-md:py-2"
                            key={`${measure}:${grouping}:${columnIndex}`}
                        >
                            <span className="dash-figure text-app-label text-app-ink min-w-12 font-medium whitespace-nowrap">
                                {columnName}
                            </span>
                            <div className="bg-app-fill relative flex h-6 w-full min-w-0 overflow-hidden rounded-[1px] @2xl:h-8">
                                {segments.map(({ key, selection, ...segment }, index) => (
                                    <Segment
                                        {...segment}
                                        key={key}
                                        onSelect={onSelect && (() => onSelect(selection))}
                                        selected={index === chosen}
                                        stack={stack}
                                    />
                                ))}
                                {chosen === -1 ? null : (
                                    <span
                                        aria-hidden
                                        className="pointer-events-none absolute inset-y-0"
                                        data-chart-active=""
                                        style={{
                                            left: `${segments.slice(0, chosen).reduce((sum, { width }) => sum + width, 0)}%`,
                                            width: `${segments[chosen]?.width ?? 0}%`,
                                        }}
                                    />
                                )}
                            </div>
                            <span className="dash-figure text-app-label text-app-ink font-medium whitespace-nowrap">
                                {totalLabel}
                            </span>
                        </div>
                    );
                })}
            </div>
        </figure>
    );
}
