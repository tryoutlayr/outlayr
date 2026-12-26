import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

import type { Report } from "./model";
import { distinctColors } from "./model";
import type { Dimension } from "./options";
import type { Reading } from "./reading";
import type { ReportPlot as Plot } from "./report-plot";

// A failed chunk drops only the plot; the chunk-reload guard still reloads after a stale deploy.
const noPlot: (props: ComponentProps<typeof Plot>) => null = () => null;
export const ReportPlot = lazy(async () => ({
    default: await import("./report-plot").then((module) => module.ReportPlot).catch(() => noPlot),
}));

const PLOT_ROW =
    "border-app-rule grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t py-3 first:border-t-0 max-md:gap-2.5 max-md:py-2";

function PlotFallback({ rows }: { rows: number }) {
    return (
        <div aria-hidden className="border-app-rule flex flex-col border-b">
            {Array.from({ length: rows }, (_, index) => (
                <div className={PLOT_ROW} key={index}>
                    <span className="col-span-3 block h-6 w-full @2xl:h-8" />
                </div>
            ))}
        </div>
    );
}

/** The report chart loads its plot on demand. */
export function Chart(props: ComponentProps<typeof Plot>) {
    return (
        <div className="min-w-0">
            <Suspense fallback={<PlotFallback rows={props.report.columns.length} />}>
                <ReportPlot {...props} />
            </Suspense>
        </div>
    );
}

function Dot({ color }: { color: string }) {
    return <span aria-hidden className="inline-block size-[9px] shrink-0 rounded-full" style={{ background: color }} />;
}

function rowColor(row: Report["rows"][number], kind: Dimension, index: number, colors: readonly string[]) {
    if (kind === "category" || kind === "subcategory") {
        return row.label.color ?? "var(--color-app-strong)";
    }
    return colors[index] ?? row.label.color ?? "var(--color-app-strong)";
}

export function ChartTotals({ kind, report, words }: { kind: Dimension; report: Report; words: Reading }) {
    const categoryRows = kind === "category" || kind === "subcategory";
    const colorList = report.rows.map((row) => row.label.color);
    const colors = categoryRows
        ? colorList.map((color) => color ?? "var(--color-app-strong)")
        : distinctColors(colorList);
    return (
        <section className="mt-2 flex min-w-0 flex-col gap-1">
            <h3 className="text-app-title flex min-h-10 items-center font-semibold">{words.copy.results.totals}</h3>
            <ul className="m-0 grid list-none grid-cols-1 gap-x-8 p-0 @3xl:grid-cols-2">
                {report.rows.map((row, index) => (
                    <li
                        className="border-app-rule flex min-h-10 min-w-0 items-center justify-between gap-3 border-b"
                        key={`${row.label.special ?? "row"}:${row.label.id}`}
                    >
                        <span className="flex min-w-0 items-center gap-2">
                            <Dot color={rowColor(row, kind, index, colors)} />
                            <span className="min-w-0 truncate">{words.rowName(row.label, kind)}</span>
                        </span>
                        <span className="dash-figure text-app-label shrink-0 font-medium whitespace-nowrap">
                            {words.measureValue(report.measure, row.total)}
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
