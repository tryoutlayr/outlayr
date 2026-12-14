import PrinterIcon from "@hugeicons/core-free-icons/PrinterIcon";
import { Button } from "panelui-web/button";
import { Tabs } from "panelui-web/tabs";
import type { ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";

import { Chart, Legend } from "./chart";
import type { Definition, Report } from "./model";
import { Pivot } from "./pivot";
import type { Reading } from "./reading";

/** The part of a definition that decides how a report reads, which is all a shared copy keeps. */
export type Arrangement = Pick<Definition, "columns" | "measure" | "rows">;

export type ReportView = "chart" | "table";

interface ReportResultsProps {
    averages: boolean;
    definition: Arrangement;
    empty: boolean;
    meta?: ReactNode;
    /** What stands in for the chart and the table when the report has no entries. */
    noData?: ReactNode;
    onPrint: () => void;
    onView: (view: ReportView) => void;
    report: Report;
    title: ReactNode;
    view: ReportView;
    words: Reading;
}

/** The report a definition compiles to, titled and switchable between its chart and its table. */
export function ReportResults({
    averages,
    definition,
    empty,
    meta,
    noData,
    onPrint,
    onView,
    report,
    title,
    view,
    words,
}: ReportResultsProps) {
    const { copy } = words;
    const chartLabel = copy.chart.label({
        columns: copy.groupings[definition.columns].name.value,
        measure: copy.measures[definition.measure].value,
        rows: copy.dimensions[definition.rows].value,
    }).value;
    const { columns, rise, totals, measure } = report;
    const unit = copy.groupings[definition.columns];
    const [first] = columns;
    const last = columns.at(-1);
    const grouped = definition.columns !== "none";
    const riseTone = { spending: "text-app-spend", income: "text-app-income", count: "", average: "", net: "" }[
        measure
    ];
    return (
        <section className="app-rise-in flex min-w-0 flex-1 flex-col">
            <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pb-3">
                <div className="min-w-0">
                    <h2 className="text-app-heading font-semibold wrap-break-word">{title}</h2>
                    {meta ? <p className="text-muted-foreground text-app-label mt-0.5">{meta}</p> : null}
                </div>
                {empty ? null : (
                    <Tabs
                        onValueChange={(next) => {
                            if (next === "chart" || next === "table") {
                                onView(next);
                            }
                        }}
                        value={view}
                        variant="segmented"
                    >
                        <Tabs.List aria-label={copy.results.view.value}>
                            <Tabs.Trigger value="chart">{copy.results.chart}</Tabs.Trigger>
                            <Tabs.Trigger value="table">{copy.results.table}</Tabs.Trigger>
                        </Tabs.List>
                    </Tabs>
                )}
            </header>
            <div className="border-border rounded-app-lg min-w-0 overflow-hidden border">
                {empty ? (
                    noData
                ) : (
                    <>
                        <dl className="border-border flex flex-wrap gap-x-6 gap-y-3 border-b px-4 py-3">
                            <div>
                                <dt className="text-muted-foreground text-app-caption">
                                    {grouped
                                        ? copy.kpi.total({
                                              count: String(columns.length),
                                              unit: (columns.length === 1 ? unit.one : unit.many).value,
                                          })
                                        : copy.kpi.totalPlain}
                                </dt>
                                <dd className="dash-figure text-app-body font-semibold">
                                    {words.measureValue(measure, totals.total)}
                                </dd>
                            </div>
                            {grouped ? (
                                <div>
                                    <dt className="text-muted-foreground text-app-caption">{unit.average}</dt>
                                    <dd className="dash-figure text-app-body font-semibold">
                                        {words.measureValue(measure, totals.average)}
                                    </dd>
                                </div>
                            ) : null}
                            {rise && first && last ? (
                                <div className="min-w-0 flex-auto">
                                    <dt className="text-muted-foreground text-app-caption">
                                        {copy.kpi.rise({
                                            from: words.columnName(definition.columns, first, columns),
                                            to: words.columnName(definition.columns, last, columns),
                                        })}
                                    </dt>
                                    <dd className="text-app-body flex flex-wrap items-baseline gap-x-2 font-medium">
                                        <span className="min-w-0 wrap-anywhere">
                                            {words.rowName(rise.label, definition.rows)}
                                        </span>
                                        <span className={`dash-figure whitespace-nowrap ${riseTone}`}>
                                            +{words.measureValue(measure, rise.delta)}
                                        </span>
                                    </dd>
                                </div>
                            ) : null}
                        </dl>
                        {view === "chart" ? (
                            <div className="border-border flex min-w-0 flex-col gap-3 border-b p-4">
                                <Legend kind={definition.rows} report={report} words={words} />
                                <Chart
                                    grouping={definition.columns}
                                    kind={definition.rows}
                                    label={chartLabel}
                                    report={report}
                                    words={words}
                                />
                            </div>
                        ) : null}
                        <Pivot
                            averages={averages}
                            grouping={definition.columns}
                            kind={definition.rows}
                            report={report}
                            words={words}
                        />
                    </>
                )}
            </div>
            {empty ? null : (
                <footer className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-muted-foreground text-app-caption">{copy.results.sorted}</span>
                    <Button
                        className="text-muted-foreground hover:text-foreground"
                        onClick={onPrint}
                        size="sm"
                        variant="ghost"
                    >
                        <Glyph icon={PrinterIcon} size={15} />
                        {copy.results.print}
                    </Button>
                </footer>
            )}
        </section>
    );
}
