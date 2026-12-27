import { useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { ChartPath, ChartSpan, useChartSpring } from "@/components/ui/chart-motion";
import { heightOn } from "@/components/ui/chart-outline";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import { FIGURE, stepStyle } from "../parts";
import { bestMonthOf, monthValue, plotOf } from "./model";
import type { MonthPoint, YearModel, YearPlot } from "./model";
import type { Measure } from "./options";

const PLOT_HEIGHT = "h-[122px] @[440px]:h-[150px] @[820px]:h-[236px]";
const LABEL_PAD = "pt-4";
const CHART_MONTHS = 12;

const xOf = (index: number) => ((index + 0.5) / CHART_MONTHS) * 100;

const pathOf = (points: readonly MonthPoint[]) =>
    points.map((point, index) => `${index === 0 ? "M" : "L"}${xOf(point.index)} ${point.y}`).join(" ");

const monthLetter = (label: string) => [...label][0] ?? "";

/** A line keeps its key while it covers the same months. Only the last one can grow or shrink, as no gap follows it. */
function lineKey({ segments }: YearPlot, month: number | undefined) {
    const line = segments.find((points) => points.some((point) => point.index === month));
    return `${line?.[0]?.index}-${line === segments.at(-1) ? "" : line?.at(-1)?.index}`;
}

/** The filled mark. It springs with the line's own heights, so it stays on the line while either one moves. */
function YearMarker({ index, plot }: { index: number; plot: YearPlot }) {
    const ref = useRef<HTMLSpanElement>(null);
    const known = plot.points.flatMap((point) => (point === null ? [] : [{ x: xOf(point.index), y: point.y }]));
    const heights = Array.from({ length: CHART_MONTHS }, (_, month) => heightOn(known, xOf(month)));
    useChartSpring<string>(
        () => ({ ...Object.fromEntries(heights.entries()), x: xOf(index) }),
        (frame) => {
            const x = frame.x ?? 0;
            const live = heights.map((height, month) => ({ x: xOf(month), y: frame[month] ?? height }));
            if (ref.current) {
                ref.current.style.left = `${x}%`;
                ref.current.style.top = `${heightOn(live, x)}%`;
            }
        },
        // There is no line to ride over a missing month.
        { plotOf: () => lineKey(plot, index) }
    );
    return (
        <span
            className="bg-app-ink absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
            data-year="dot"
            ref={ref}
            style={stepStyle(index, { left: `${xOf(index)}%`, top: `${heights[index] ?? 0}%` })}
        />
    );
}

interface YearChartProps {
    action?: ReactNode;
    measure: Measure;
    model: YearModel;
    onSelect: (month: string) => void;
    selected: string | null;
}

/** Twelve months on one dashed average: missing months are gaps and the selected or best month is the filled mark. */
export function YearChart({ action, measure, model, onSelect, selected }: YearChartProps) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-year");
    const fmt = useInsightsFormat(ledger);
    const plot = plotOf(model, measure);
    const best = bestMonthOf(model.months, measure);
    const emphasis = selected ?? best?.key ?? null;
    const marked = plot.points.findIndex((point) => point !== null && point.key === emphasis);
    const activeKeys = model.months.filter((month) => month.active).map((month) => month.key);
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    let roving = activeKeys.at(-1) ?? null;
    if (selected !== null && activeKeys.includes(selected)) {
        roving = selected;
    }
    if (focusKey !== null && activeKeys.includes(focusKey)) {
        roving = focusKey;
    }
    const averageLabel = measure === "spent" || model.activeCount <= 3 ? copy.chart.monthlyAverage : copy.chart.average;
    const title = copy.chart[measure];

    const focusMonth = (key: string | undefined) => {
        if (key === undefined) {
            return;
        }
        setFocusKey(key);
        rootRef.current?.querySelector<HTMLElement>(`[data-year-month="${key}"]`)?.focus();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, key: string) => {
        const index = activeKeys.indexOf(key);
        if (index === -1) {
            return;
        }
        let next = index;
        switch (event.key) {
            case "ArrowLeft": {
                next = index - 1;
                break;
            }
            case "ArrowRight": {
                next = index + 1;
                break;
            }
            case "Home": {
                next = 0;
                break;
            }
            case "End": {
                next = activeKeys.length - 1;
                break;
            }
            default: {
                return;
            }
        }
        event.preventDefault();
        focusMonth(activeKeys[Math.min(Math.max(next, 0), activeKeys.length - 1)]);
    };

    return (
        <section aria-label={title.value} className="mt-2 min-w-0">
            <div className="border-app-rule flex min-h-12 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t py-2">
                <h2 className="text-app-title min-w-0 font-semibold">{title}</h2>
                <div className="ml-auto flex min-w-0 shrink-0 items-center gap-2">
                    {action ?? (
                        <span className="text-muted-foreground text-app-label whitespace-nowrap">
                            {averageLabel.value}{" "}
                            <span className={cn(FIGURE, "font-medium")}>{fmt.whole(model.averages[measure])}</span>
                        </span>
                    )}
                </div>
            </div>
            <figure
                aria-label={copy.chart.aria({ measure: copy.measure[measure].value, year: model.year }).value}
                className="m-0 min-w-0"
            >
                <div className="relative mt-4 min-w-0">
                    <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-0", PLOT_HEIGHT)}>
                        <span className="border-app-rule absolute inset-x-0 top-0 border-t" />
                        <span className="border-app-rule absolute inset-x-0 bottom-0 border-b" />
                        {model.activeCount === 0 ? null : (
                            <ChartSpan
                                className="border-app-muted absolute inset-x-0 -translate-y-1/2 border-t border-dashed"
                                data-year="average"
                                dimension="top"
                                value={plot.averageY}
                            />
                        )}
                        {plot.segments.some((segment) => segment.length > 1) ? (
                            <svg
                                className="absolute inset-0 h-full w-full overflow-visible"
                                preserveAspectRatio="none"
                                viewBox="0 0 100 100"
                            >
                                {plot.segments
                                    .filter((segment) => segment.length > 1)
                                    .map((segment) => (
                                        <ChartPath
                                            d={pathOf(segment)}
                                            data-year="line"
                                            fill="none"
                                            key={lineKey(plot, segment[0]?.index)}
                                            stroke="var(--color-app-ink)"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            vectorEffect="non-scaling-stroke"
                                        />
                                    ))}
                            </svg>
                        ) : null}
                    </div>
                    <div className="relative grid grid-cols-12" ref={rootRef}>
                        {model.months.map((month, index) => {
                            const point = plot.points[index] ?? null;
                            const label = fmt.month(month.key);
                            if (!month.active || point === null) {
                                return (
                                    <div aria-hidden key={index} className="min-w-0 text-center">
                                        <span className={cn("block", PLOT_HEIGHT)} />
                                        <span
                                            className={cn(
                                                "text-muted-foreground text-app-label block font-medium tabular-nums",
                                                LABEL_PAD
                                            )}
                                        >
                                            <span className="hidden @[440px]:inline">{label}</span>
                                            <span className="@[440px]:hidden">{monthLetter(label)}</span>
                                        </span>
                                        <span
                                            className={cn(
                                                "text-muted-foreground text-app-label hidden pt-1 font-medium tabular-nums @[440px]:block"
                                            )}
                                        >
                                            –
                                        </span>
                                    </div>
                                );
                            }
                            const value = monthValue(month, measure);
                            return (
                                <button
                                    aria-label={
                                        copy.chart.monthAria({
                                            measure: copy.measure[measure].value,
                                            month: fmt.longMonth(`${month.key}-15`),
                                            value: fmt.whole(value),
                                        }).value
                                    }
                                    aria-pressed={selected === month.key}
                                    className="focus-visible:outline-app-tint block min-w-0 rounded-none border-0 bg-transparent p-0 text-center outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
                                    data-inspected={selected === month.key ? "true" : undefined}
                                    data-year-month={month.key}
                                    key={index}
                                    onClick={() => onSelect(month.key)}
                                    onFocus={() => setFocusKey(month.key)}
                                    onKeyDown={(event) => onKeyDown(event, month.key)}
                                    tabIndex={roving === month.key ? 0 : -1}
                                    type="button"
                                >
                                    <span className={cn("relative block", PLOT_HEIGHT)}>
                                        <ChartSpan
                                            aria-hidden
                                            basis={lineKey(plot, index)}
                                            className="border-app-ink bg-app-bg absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                                            data-year="dot"
                                            dimension="top"
                                            style={stepStyle(index)}
                                            value={point.y}
                                        />
                                    </span>
                                    <span
                                        className={cn(
                                            "text-app-label block font-medium tabular-nums",
                                            LABEL_PAD,
                                            marked === index ? "text-app-ink" : "text-muted-foreground"
                                        )}
                                    >
                                        <span className="hidden @[440px]:inline">{label}</span>
                                        <span className="@[440px]:hidden">{monthLetter(label)}</span>
                                    </span>
                                    <span className="text-app-ink text-app-label hidden pt-1 font-medium tabular-nums @[440px]:block">
                                        {fmt.whole(value)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    {marked === -1 ? null : (
                        <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-0", PLOT_HEIGHT)}>
                            <YearMarker index={marked} plot={plot} />
                        </div>
                    )}
                </div>
                <figcaption className="sr-only">
                    {title.value} · {model.year}
                </figcaption>
            </figure>
        </section>
    );
}
