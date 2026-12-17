import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { distinctColors } from "./model";
import type { Report } from "./model";
import type { Dimension, Grouping } from "./options";
import type { Reading } from "./reading";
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
    pressed: boolean;
    selected: boolean;
    width: number;
}

function Segment({ ariaLabel, color, onSelect, pressed, selected, width }: SegmentProps) {
    const style = { background: color, width: `${Math.max(width, 0)}%` };
    if (onSelect === undefined) {
        return <span aria-hidden className="block h-6 flex-none @2xl:h-8" style={style} />;
    }
    return (
        <Button
            aria-label={ariaLabel}
            aria-pressed={pressed}
            className={cn(
                "focus-visible:outline-app-tint relative z-0 block h-6 min-w-0 flex-none cursor-pointer rounded-none border-0 p-0 outline-none hover:bg-transparent focus-visible:z-1 focus-visible:outline-2 focus-visible:outline-offset-2 @2xl:h-8",
                selected && "z-1 outline-2 outline-offset-2 outline-(--color-app-ink)"
            )}
            data-inspected={selected ? "true" : undefined}
            data-report="bar"
            onClick={onSelect}
            style={style}
            type="button"
            variant="ghost"
        />
    );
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
            <div className="border-app-rule flex flex-col border-b">
                {hasBars ? null : (
                    <div className="text-muted-foreground text-app-label py-6 text-center">
                        {words.copy.noData.title}
                    </div>
                )}
                {columns.map((column, columnIndex) => {
                    const total = totals.values[columnIndex] ?? 0;
                    const columnName = words.columnName(grouping, column, columns);
                    const totalLabel = words.measureValue(measure, total);
                    return (
                        <div
                            className="border-app-rule grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t py-3 first:border-t-0 max-md:gap-2.5 max-md:py-2"
                            key={column.key}
                        >
                            <span className="dash-figure text-app-label text-app-ink min-w-12 font-medium whitespace-nowrap">
                                {columnName}
                            </span>
                            <div className="bg-app-fill flex h-6 w-full min-w-0 overflow-hidden rounded-[1px] @2xl:h-8">
                                {grouped
                                    ? rows.map((row, rowIndex) => {
                                          const value = row.values[columnIndex] ?? 0;
                                          let scale = rows.reduce(
                                              (sum, each) => sum + Math.max(each.values[columnIndex] ?? 0, 0),
                                              0
                                          );
                                          if (scale <= 0) {
                                              scale = Math.max(total, 0);
                                          }
                                          if (value <= 0 || scale <= 0) {
                                              return null;
                                          }
                                          const rowName = words.rowName(row.label, kind);
                                          const color = colors[rowIndex] ?? "var(--chart-1)";
                                          const isSelected =
                                              selected?.rowId === row.label.id && selected.columnKey === column.key;
                                          return (
                                              <Segment
                                                  ariaLabel={`${rowName}, ${columnName}, ${words.measureValue(measure, value)}`}
                                                  color={color}
                                                  key={row.label.id}
                                                  onSelect={
                                                      onSelect === undefined
                                                          ? undefined
                                                          : () =>
                                                                onSelect({ columnKey: column.key, rowId: row.label.id })
                                                  }
                                                  pressed={isSelected}
                                                  selected={isSelected}
                                                  width={(value / scale) * 100}
                                              />
                                          );
                                      })
                                    : (() => {
                                          let scale = maxSingle;
                                          if (scale <= 0) {
                                              scale = Math.abs(total) > 0 ? Math.abs(total) : 1;
                                          }
                                          const value = Math.abs(total);
                                          const isSelected =
                                              selected?.rowId === "total" && selected.columnKey === column.key;
                                          return (
                                              <Segment
                                                  ariaLabel={`${words.title({ columns: grouping, rows: kind })}, ${columnName}, ${totalLabel}`}
                                                  color={seriesColor(measure)}
                                                  onSelect={
                                                      onSelect === undefined
                                                          ? undefined
                                                          : () => onSelect({ columnKey: column.key, rowId: "total" })
                                                  }
                                                  pressed={isSelected}
                                                  selected={isSelected}
                                                  width={value === 0 ? 0 : (value / scale) * 100}
                                              />
                                          );
                                      })()}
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
