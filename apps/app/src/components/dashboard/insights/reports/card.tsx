import type { ReactNode } from "react";

import { LeftOutNote } from "@/components/dashboard/left-out-note";

import { Chart, ChartTotals } from "./chart";
import type { Definition, Report } from "./model";
import { Pivot } from "./pivot";
import type { Reading } from "./reading";
import type { ReportSelection } from "./selection";

/** The part of a definition that decides how a report reads, which is all a shared copy keeps. */
export type Arrangement = Pick<Definition, "columns" | "measure" | "rows">;

export type ReportView = "chart" | "pivot";

export interface ReportResultsProps {
    arrangement: Arrangement;
    compact?: boolean;
    empty: boolean;
    /** What stands in for the chart and the table when the report has no entries. */
    noData?: ReactNode;
    onSelect?: (selection: ReportSelection) => void;
    report: Report;
    selected?: ReportSelection | null;
    view: ReportView;
    words: Reading;
}

/** A report's chart or pivot, with its range totals under the chart outside the compact builder preview. */
export function ReportResults({
    arrangement,
    compact = false,
    empty,
    noData,
    onSelect,
    report,
    selected,
    view,
    words,
}: ReportResultsProps) {
    const { copy } = words;
    const chartLabel = copy.chart.label({
        columns: copy.groupings[arrangement.columns].name.value,
        measure: copy.measures[arrangement.measure].value,
        rows: copy.dimensions[arrangement.rows].value,
    }).value;
    if (empty) {
        return <section className="flex min-w-0 flex-1 flex-col">{noData}</section>;
    }
    const note = compact ? null : <LeftOutNote count={report.leftOut} />;
    if (view === "chart") {
        return (
            <section className="flex min-w-0 flex-col gap-2">
                {note}
                {compact ? null : (
                    <div className="flex min-h-10 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <h3 className="text-app-title min-w-0 font-semibold">{words.title(arrangement)}</h3>
                        <span className="text-muted-foreground text-app-label flex items-baseline gap-1.5 whitespace-nowrap">
                            <span>{copy.table.average}</span>
                            <span className="text-app-ink dash-figure font-medium">
                                {words.measureValue(report.measure, report.totals.average)}
                            </span>
                        </span>
                    </div>
                )}
                <Chart
                    grouping={arrangement.columns}
                    kind={arrangement.rows}
                    label={chartLabel}
                    onSelect={onSelect}
                    report={report}
                    selected={selected}
                    words={words}
                />
                {compact ? null : <ChartTotals kind={arrangement.rows} report={report} words={words} />}
            </section>
        );
    }
    return (
        <section className="flex min-w-0 flex-col">
            {note}
            <Pivot
                averages={false}
                grouping={arrangement.columns}
                kind={arrangement.rows}
                onSelect={onSelect}
                report={report}
                selected={selected}
                words={words}
            />
        </section>
    );
}
