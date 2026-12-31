import { useBox } from "@outlayr/shared/use-box";
import { useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, PointerEvent } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { ChartDot, ChartGroup, ChartPath, ChartSpan, useChartSpring } from "@/components/ui/chart-motion";
import type { Period } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import { niceScale } from "../parts";
import { useInsightsLayout } from "../use-wide";
import type { RankChart, RankSeries } from "./ranks";

export type ChartMode = "amount" | "rank";

const PHONE_UNMEASURED = { height: 0, width: 358 };
const DESKTOP_UNMEASURED = { height: 0, width: 900 };
const MONTH_FONT = 13;
const TICK_FONT = 12;
const LABEL_GAP_PHONE = 22;
const LABEL_GAP_DESKTOP = 24;
const AMOUNT_LABEL_GAP_PHONE = 24;
const AMOUNT_LABEL_GAP_DESKTOP = 30;
const ROW_HEIGHT = 30;
const AXIS_TOP_PHONE = 28;
const AXIS_TOP_DESKTOP = 30;
const AXIS_BOTTOM = 16;
const AMOUNT_HEIGHT_PHONE = 250;
const AMOUNT_HEIGHT_DESKTOP = 340;
const DIM = 0.55;

interface Point {
    index: number;
    rank: number | null;
    value: number;
    x: number;
    y: number;
}

interface LabelItem {
    amount: string;
    id: string;
    name: string;
    order: number;
    pointX: number;
    pointY: number;
    series: RankSeries;
    y: number;
}

interface Geometry {
    axisTop: number;
    compact: boolean;
    height: number;
    labelGap: number;
    labelX: number;
    plotBottom: number;
    plotLeft: number;
    plotRight: number;
    plotTop: number;
    scale: { high: number; low: number; ticks: number[] };
    width: number;
    xOf: (index: number) => number;
    yOf: (rank: number | null, value: number) => number;
    yOfAmount: (value: number) => number;
    yOfRank: (rank: number) => number;
}

function geometryOf(chart: RankChart, mode: ChartMode, width: number): Geometry {
    const compact = width < 560;
    const labelWidth = compact
        ? Math.min(172, Math.max(128, width * 0.47))
        : Math.min(250, Math.max(196, width * 0.24));
    const labelX = width - labelWidth;
    let plotLeft = 12;
    if (mode === "amount") {
        plotLeft = compact ? 36 : 54;
    } else if (!compact) {
        plotLeft = 32;
    }
    let rightGap = compact ? 8 : 28;
    let labelGap = compact ? LABEL_GAP_PHONE : LABEL_GAP_DESKTOP;
    if (mode === "amount") {
        rightGap = compact ? 34 : 56;
        labelGap = compact ? AMOUNT_LABEL_GAP_PHONE : AMOUNT_LABEL_GAP_DESKTOP;
    }
    const plotRight = labelX - rightGap;
    const axisTop = compact ? AXIS_TOP_PHONE : AXIS_TOP_DESKTOP;
    const rankHeight = axisTop + chart.maxRank * ROW_HEIGHT + AXIS_BOTTOM;
    const labelRoom = axisTop + chart.visible.length * labelGap + AXIS_BOTTOM;
    // Amounts take the height of the ranks when that is enough, so a switch of measure leaves the page below alone.
    const amountHeight = compact ? AMOUNT_HEIGHT_PHONE : AMOUNT_HEIGHT_DESKTOP;
    const height = Math.max(rankHeight, labelRoom, mode === "amount" ? amountHeight : 0);
    const plotTop = axisTop + 4;
    const plotBottom = height - AXIS_BOTTOM;
    const count = chart.columns.length;
    const allValues = chart.visible.flatMap((series) =>
        series.values.flatMap((value) => (value === null ? [] : [value]))
    );
    const scale = niceScale(Math.min(...allValues, 0), Math.max(...allValues, 0));
    const xOf = (index: number) => (count <= 1 ? plotLeft : plotLeft + (index / (count - 1)) * (plotRight - plotLeft));
    const yOfRank = (rank: number) => axisTop + (rank - 0.5) * ROW_HEIGHT;
    const yOfAmount = (value: number) =>
        plotBottom - ((value - scale.low) / (scale.high - scale.low)) * (plotBottom - plotTop);
    const yOf = (rank: number | null, value: number) =>
        mode === "rank" ? yOfRank(rank ?? chart.maxRank) : yOfAmount(value);
    return {
        axisTop,
        compact,
        height,
        labelGap,
        labelX,
        plotBottom,
        plotLeft,
        plotRight,
        plotTop,
        scale,
        width,
        xOf,
        yOf,
        yOfAmount,
        yOfRank,
    };
}

/** Both measures draw the same commands, so a rank line's bends relax on the way to an amount's straight runs. */
function linePath(segment: readonly Point[], mode: ChartMode) {
    const [first, ...rest] = segment;
    if (first === undefined) {
        return "";
    }
    let d = `M${first.x} ${first.y}`;
    let previous = first;
    for (const point of rest) {
        const dx = point.x - previous.x;
        const [reach, rise] = mode === "rank" ? [0.45, 0] : [1 / 3, (point.y - previous.y) / 3];
        d += ` C${previous.x + dx * reach} ${previous.y + rise} ${point.x - dx * reach} ${point.y - rise} ${point.x} ${point.y}`;
        previous = point;
    }
    return d;
}

function straightPath(segment: readonly Point[]) {
    const [first, ...rest] = segment;
    if (first === undefined) {
        return "";
    }
    return `M${first.x} ${first.y}${rest.map((point) => ` L${point.x} ${point.y}`).join("")}`;
}

function segmentsOf(points: readonly (Point | null)[]) {
    const segments: Point[][] = [];
    let current: Point[] = [];
    for (const point of points) {
        if (point === null) {
            if (current.length > 0) {
                segments.push(current);
                current = [];
            }
        } else {
            current.push(point);
        }
    }
    if (current.length > 0) {
        segments.push(current);
    }
    return segments;
}

const lastValueOf = (series: RankSeries) => {
    for (let index = series.values.length - 1; index >= 0; index -= 1) {
        const value = series.values[index];
        if (value !== null && value !== undefined) {
            return value;
        }
    }
    return 0;
};

const lastRankOf = (series: RankSeries) => {
    if (series.latestRank !== null) {
        return series.latestRank;
    }
    for (let index = series.ranks.length - 1; index >= 0; index -= 1) {
        const rank = series.ranks[index];
        if (rank !== null && rank !== undefined) {
            return rank;
        }
    }
    return null;
};

function labelsOf(
    chart: RankChart,
    pointMap: ReadonlyMap<string, readonly (Point | null)[]>,
    formatAmount: (value: number) => string,
    labelOf: (series: RankSeries) => string,
    geometry: Geometry
): LabelItem[] {
    const items: LabelItem[] = chart.visible
        .flatMap((series, order) => {
            const points = pointMap.get(series.id) ?? [];
            const point = points.findLast((each): each is Point => each !== null);
            if (point === undefined) {
                return [];
            }
            return [
                {
                    amount: formatAmount(lastValueOf(series)),
                    id: series.id,
                    name: labelOf(series),
                    order,
                    pointX: point.x,
                    pointY: point.y,
                    series,
                    y: point.y,
                },
            ];
        })
        .toSorted((a, b) => a.y - b.y || a.order - b.order);
    for (let index = 1; index < items.length; index += 1) {
        const previous = items[index - 1];
        const item = items[index];
        if (previous !== undefined && item !== undefined) {
            item.y = Math.max(item.y, previous.y + geometry.labelGap);
        }
    }
    const overflow = (items.at(-1)?.y ?? 0) - (geometry.height - 10);
    if (overflow > 0) {
        for (const item of items) {
            item.y -= overflow;
        }
    }
    for (let index = items.length - 2; index >= 0; index -= 1) {
        const item = items[index];
        const next = items[index + 1];
        if (item !== undefined && next !== undefined) {
            item.y = Math.min(item.y, next.y - geometry.labelGap);
        }
    }
    const [first] = items;
    const underflow = 10 - (first?.y ?? 10);
    if (underflow > 0) {
        for (const item of items) {
            item.y += underflow;
        }
    }
    return items;
}

function dotRadius(active: boolean, scrubbed: boolean) {
    if (active) {
        return scrubbed ? 9 : 8;
    }
    return scrubbed ? 6 : 5;
}

const CHART_CSS = `
@keyframes app-rank-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@media (prefers-reduced-motion: no-preference) {
  [data-rank-line] { stroke-dasharray: 1; animation: app-rank-draw var(--duration-app-dissolve) var(--ease-app-slide) both; }
  [data-rank-move] { transition: opacity var(--duration-app-dissolve) var(--ease-app-dissolve); }
}
@media (prefers-reduced-motion: reduce) {
  [data-rank-line] { animation: none; stroke-dasharray: none; }
}
`;

function SinglePeriodBars({
    chart,
    colorOf,
    formatAmount,
    formatMonth,
    labelOf,
    onSelect,
    selectedId,
    defaultId,
}: Omit<MoverChartProps, "formatAxis" | "mode" | "ariaLabel" | "dimensionLabel">) {
    const copy = useIntlayer("dashboard-insights-breakdown");
    const [hoverId, setHoverId] = useState<string | null>(null);
    const [column] = chart.columns;
    if (column === undefined) {
        return null;
    }
    const activeId = hoverId ?? selectedId ?? defaultId;
    const top = Math.max(...chart.visible.map((series) => Math.abs(lastValueOf(series))), 0);
    const total = Math.abs(chart.totals.at(-1) ?? 0);
    return (
        <div className="min-w-0">
            <div className="mb-1 flex min-h-9 flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-app-title font-semibold">{formatMonth(column)}</h3>
                <span className="text-muted-foreground text-app-label">
                    {copy.table.shareOf({ span: formatAmount(total) })}
                </span>
            </div>
            <div className="border-app-rule border-b">
                {chart.visible.map((series) => {
                    const value = lastValueOf(series);
                    const name = labelOf(series);
                    const color = colorOf(series);
                    const selected = selectedId === series.id;
                    const lit = activeId === series.id;
                    return (
                        <Button
                            aria-pressed={selected}
                            className={cn(
                                "border-app-rule grid min-h-11 w-full grid-cols-[1.5rem_minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-none border-t px-0 text-left first:border-t-0",
                                lit ? "bg-app-hover" : "hover:bg-app-hover"
                            )}
                            data-inspected={selected ? "true" : undefined}
                            key={series.id}
                            onClick={() => onSelect(series.id)}
                            onPointerEnter={() => setHoverId(series.id)}
                            onPointerLeave={() => setHoverId(null)}
                            type="button"
                            variant="ghost"
                        >
                            <span className="text-muted-foreground text-app-label font-mono tabular-nums">
                                {series.latestRank ?? lastRankOf(series) ?? ""}
                            </span>
                            <span className="flex min-w-0 items-center gap-2">
                                <span
                                    aria-hidden
                                    className="size-2.5 shrink-0 rounded-full"
                                    style={{ background: color }}
                                />
                                <span className="text-app-label min-w-0 truncate font-medium">{name}</span>
                            </span>
                            <span aria-hidden className="bg-app-fill h-2.5 w-full overflow-hidden rounded-xs">
                                <ChartSpan
                                    className="block h-full rounded-xs"
                                    style={{ background: color }}
                                    value={top === 0 ? 0 : Math.min((Math.abs(value) / top) * 100, 100)}
                                />
                            </span>
                            <span className="dash-figure text-app-label text-right font-medium whitespace-nowrap">
                                {formatAmount(value)}
                            </span>
                        </Button>
                    );
                })}
            </div>
        </div>
    );
}

export interface MoverChartProps {
    ariaLabel: string;
    chart: RankChart;
    colorOf: (series: RankSeries) => string;
    defaultId: string | null;
    dimensionLabel: string;
    formatAmount: (value: number) => string;
    formatAxis: (value: number) => string;
    formatMonth: (period: Period) => string;
    labelOf: (series: RankSeries) => string;
    mode: ChartMode;
    onSelect: (id: string, column?: string) => void;
    selectedId: string | null;
}

function ChartSeries({
    activeId,
    chart,
    colorOf,
    compact,
    labelOf,
    mode,
    onChoose,
    onHover,
    pointMap,
    scrubIndex,
    selectedId,
}: {
    activeId: string | null;
    chart: RankChart;
    colorOf: (series: RankSeries) => string;
    compact: boolean;
    labelOf: (series: RankSeries) => string;
    mode: ChartMode;
    onChoose: (id: string) => void;
    onHover: (id: string | null) => void;
    pointMap: ReadonlyMap<string, readonly (Point | null)[]>;
    scrubIndex: number | null;
    selectedId: string | null;
}) {
    const activeWidth = compact ? 5 : 6.5;
    const lineWidth = 3;
    return (
        <>
            {chart.visible.map((series) => {
                const points = pointMap.get(series.id) ?? [];
                const segments = segmentsOf(points);
                const color = colorOf(series);
                const active = activeId === series.id;
                const lit = active || activeId === null;
                const selected = selectedId === series.id;
                const name = labelOf(series);
                return (
                    <g data-rank-move key={series.id} style={{ opacity: lit ? 1 : DIM }}>
                        {segments.map((segment, index) => {
                            const d = linePath(segment, mode);
                            if (segment.length < 2) {
                                return null;
                            }
                            return (
                                <g key={index}>
                                    <ChartPath
                                        data-rank-line
                                        d={d}
                                        fill="none"
                                        pathLength={1}
                                        stroke="var(--color-app-bg)"
                                        strokeLinecap="round"
                                        strokeWidth={(active ? activeWidth : lineWidth) + 5}
                                    />
                                    <ChartPath
                                        data-rank-line
                                        d={d}
                                        fill="none"
                                        pathLength={1}
                                        stroke={color}
                                        strokeLinecap="round"
                                        strokeWidth={active ? activeWidth : lineWidth}
                                    />
                                </g>
                            );
                        })}
                        {points.map((point) =>
                            point === null ? null : (
                                <ChartDot
                                    cx={point.x}
                                    cy={point.y}
                                    fill={color}
                                    key={point.index}
                                    r={dotRadius(active, scrubIndex === point.index)}
                                    stroke="var(--color-app-bg)"
                                    strokeWidth={2}
                                />
                            )
                        )}
                        <path
                            aria-label={name}
                            aria-pressed={selected}
                            d={segments.map((segment) => straightPath(segment)).join(" ")}
                            fill="none"
                            onClick={() => onChoose(series.id)}
                            onPointerEnter={() => onHover(series.id)}
                            onPointerLeave={() => onHover(null)}
                            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG hit stroke has no native button; its end label is the focusable button.
                            role="button"
                            stroke="transparent"
                            strokeWidth={16}
                            style={{ cursor: "pointer", pointerEvents: "stroke" }}
                            tabIndex={-1}
                        />
                    </g>
                );
            })}
        </>
    );
}

function RankLabel({ style, y, ...props }: ComponentProps<typeof Button> & { y: number }) {
    const ref = useRef<HTMLButtonElement>(null);
    useChartSpring(
        () => ({ y }),
        (frame) => {
            if (ref.current) {
                ref.current.style.translate = `0 ${frame.y}px`;
            }
        }
    );
    return <Button variant="ghost" {...props} ref={ref} style={{ ...style, translate: `0 ${y}px` }} />;
}

export function MoverChart({
    ariaLabel,
    chart,
    colorOf,
    defaultId,
    dimensionLabel,
    formatAmount,
    formatAxis,
    formatMonth,
    labelOf,
    mode,
    onSelect,
    selectedId,
}: MoverChartProps) {
    const copy = useIntlayer("dashboard-insights-breakdown");
    const { phone } = useInsightsLayout();
    const [ref, box] = useBox<HTMLDivElement>(phone ? PHONE_UNMEASURED : DESKTOP_UNMEASURED);
    const [hoverId, setHoverId] = useState<string | null>(null);
    const [scrub, setScrub] = useState<number | null>(null);
    const [cursorId, setCursorId] = useState<string | null>(null);

    if (chart.singlePeriod) {
        return (
            <SinglePeriodBars
                chart={chart}
                colorOf={colorOf}
                defaultId={defaultId}
                formatAmount={formatAmount}
                formatMonth={formatMonth}
                labelOf={labelOf}
                onSelect={onSelect}
                selectedId={selectedId}
            />
        );
    }

    const width = Math.max(box.width, phone ? 320 : 560);
    const geometry = geometryOf(chart, mode, width);
    const { axisTop, compact, height, labelX, plotBottom, plotLeft, plotRight, scale, xOf, yOf, yOfAmount, yOfRank } =
        geometry;
    const { columns } = chart;
    const count = columns.length;
    const validHover = hoverId !== null && chart.visible.some((series) => series.id === hoverId) ? hoverId : null;
    const validCursor = cursorId !== null && chart.visible.some((series) => series.id === cursorId) ? cursorId : null;
    const baseId =
        selectedId !== null && chart.visible.some((series) => series.id === selectedId) ? selectedId : defaultId;
    const activeId = validHover ?? validCursor ?? baseId;

    const pointMap = new Map<string, (Point | null)[]>();
    for (const series of chart.visible) {
        pointMap.set(
            series.id,
            series.values.map((value, index) => {
                const rank = series.ranks[index] ?? null;
                if (value === null || (mode === "rank" && rank === null)) {
                    return null;
                }
                return { index, rank, value, x: xOf(index), y: yOf(rank, value) };
            })
        );
    }
    const labelItems = labelsOf(chart, pointMap, formatAmount, labelOf, geometry);
    const scrubIndex = scrub !== null && scrub >= 0 && scrub < count ? scrub : null;
    const scrubColumn = scrubIndex === null ? undefined : columns[scrubIndex];
    const readout =
        scrubIndex === null
            ? []
            : chart.visible
                  .flatMap((series) => {
                      const value = series.values[scrubIndex];
                      if (value === null || value === undefined) {
                          return [];
                      }
                      return [{ id: series.id, name: labelOf(series), rank: series.ranks[scrubIndex] ?? null, value }];
                  })
                  .toSorted((a, b) => (a.rank ?? Number.POSITIVE_INFINITY) - (b.rank ?? Number.POSITIVE_INFINITY));

    const read = readout.find((item) => item.id === activeId);

    const orderAt = (index: number) =>
        [...chart.visible].toSorted((a, b) => {
            const ar = a.ranks[index] ?? Number.POSITIVE_INFINITY;
            const br = b.ranks[index] ?? Number.POSITIVE_INFINITY;
            if (ar !== br) {
                return ar - br;
            }
            return chart.visible.indexOf(a) - chart.visible.indexOf(b);
        });
    const choose = (id: string) => {
        setCursorId(null);
        onSelect(id, scrubColumn?.key);
    };
    const onPointerMove = (event: PointerEvent<Element>) => {
        const element = ref.current;
        if (element === null || count < 2) {
            return;
        }
        const rect = element.getBoundingClientRect();
        const x = event.clientX - rect.left;
        if (x < plotLeft - 12 || x > plotRight + 12) {
            setScrub(null);
            return;
        }
        const ratio = (x - plotLeft) / (plotRight - plotLeft);
        setScrub(Math.min(Math.max(Math.round(ratio * (count - 1)), 0), count - 1));
    };
    const onPointerLeave = () => {
        setScrub(null);
        setHoverId(null);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget) {
            return;
        }
        const columnIndex = scrubIndex ?? count - 1;
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const ordered = orderAt(columnIndex);
            const current = activeId === null ? -1 : ordered.findIndex((series) => series.id === activeId);
            const step = event.key === "ArrowUp" ? -1 : 1;
            const nextIndex =
                current === -1 ? 0 : Math.min(Math.max(current + step, 0), Math.max(ordered.length - 1, 0));
            const next = ordered[nextIndex];
            if (next !== undefined) {
                setCursorId(next.id);
                setScrub(columnIndex);
                setHoverId(null);
            }
            return;
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            if (count < 2) {
                return;
            }
            event.preventDefault();
            const current = scrubIndex ?? count - 1;
            const next = Math.min(Math.max(current + (event.key === "ArrowRight" ? 1 : -1), 0), count - 1);
            setScrub(next);
            if (cursorId === null && activeId !== null) {
                setCursorId(activeId);
            }
            return;
        }
        if (event.key === "Enter" || event.key === " ") {
            const target = validCursor ?? activeId;
            if (target !== null) {
                event.preventDefault();
                choose(target);
            }
        }
    };

    return (
        <div className="min-w-0">
            <style>{CHART_CSS}</style>
            <div className="min-w-0" ref={ref}>
                <input
                    aria-describedby="insights-rank-hint"
                    aria-label={ariaLabel}
                    aria-valuetext={(() => {
                        const month = columns[scrubIndex ?? count - 1] ?? columns[0];
                        return month === undefined ? "" : formatMonth(month);
                    })()}
                    className="sr-only"
                    max={Math.max(count - 1, 0)}
                    min={0}
                    onChange={(event) => setScrub(Number(event.currentTarget.value))}
                    onKeyDown={onKeyDown}
                    step={1}
                    type="range"
                    value={scrubIndex ?? count - 1}
                />
                {/* One line, or the chart moves under a finger on a phone. A name that does not fit is left out. */}
                <div aria-live="polite" className="text-app-label flex h-5 items-center gap-2 whitespace-nowrap">
                    {scrubColumn === undefined ? null : (
                        <>
                            <span className="text-app-ink shrink-0 font-medium">{formatMonth(scrubColumn)}</span>
                            {read === undefined ? null : (
                                <span className="text-app-ink flex min-w-0 gap-1 font-medium">
                                    <span className="truncate">{read.name}</span>{" "}
                                    <span className="shrink-0">{formatAmount(read.value)}</span>
                                </span>
                            )}
                            <span className="text-muted-foreground flex h-5 min-w-0 flex-1 flex-wrap gap-x-2 overflow-hidden leading-5 before:h-5 before:w-0">
                                {readout.map((item) =>
                                    item === read ? null : (
                                        <span key={item.id}>
                                            {item.name} {formatAmount(item.value)}
                                        </span>
                                    )
                                )}
                            </span>
                        </>
                    )}
                </div>
                {/* The drawing takes its new size at once, so what the box has not reached yet stays hidden. */}
                <ChartSpan
                    className="relative block [clip-path:inset(-8px_-100vw_-4px)]"
                    dimension="height"
                    unit="px"
                    value={height}
                >
                    <svg
                        aria-hidden
                        className="block"
                        height={height}
                        onPointerLeave={onPointerLeave}
                        onPointerMove={onPointerMove}
                        style={{ overflow: "visible", width }}
                        viewBox={`0 0 ${width} ${height}`}
                        width={width}
                    >
                        {mode === "rank"
                            ? Array.from({ length: chart.maxRank }, (_, index) => {
                                  const rank = index + 1;
                                  return (
                                      <text
                                          fill="var(--color-app-muted)"
                                          key={rank}
                                          style={{
                                              fontFamily: "var(--font-mono)",
                                              fontSize: TICK_FONT,
                                              fontWeight: 500,
                                          }}
                                          x={0}
                                          y={yOfRank(rank) + 4}
                                      >
                                          {compact ? "" : rank}
                                      </text>
                                  );
                              })
                            : scale.ticks.map((tick) => (
                                  <ChartGroup key={tick} x={0} y={yOfAmount(tick)}>
                                      <path
                                          d={`M${plotLeft} 0H${plotRight}`}
                                          fill="none"
                                          stroke={tick === 0 ? "var(--color-app-ghost)" : "var(--color-app-rule)"}
                                          strokeWidth={1}
                                      />
                                      <text
                                          fill="var(--color-app-muted)"
                                          style={{
                                              fontFamily: "var(--font-mono)",
                                              fontSize: TICK_FONT,
                                              fontWeight: 500,
                                          }}
                                          textAnchor="end"
                                          x={plotLeft - 8}
                                          y={4}
                                      >
                                          {formatAxis(tick)}
                                      </text>
                                  </ChartGroup>
                              ))}
                        {columns.map((column, index) => (
                            <g key={column.key}>
                                {mode === "rank" ? (
                                    <path
                                        d={`M${xOf(index)} ${axisTop}V${axisTop + chart.maxRank * ROW_HEIGHT}`}
                                        fill="none"
                                        stroke="var(--color-app-rule)"
                                        strokeWidth={1}
                                    />
                                ) : null}
                                <text
                                    fill={scrubIndex === index ? "var(--color-app-ink)" : "var(--color-app-muted)"}
                                    style={{
                                        fontFamily: "var(--font-mono)",
                                        fontSize: MONTH_FONT,
                                        fontWeight: 500,
                                    }}
                                    textAnchor="middle"
                                    x={xOf(index)}
                                    y={compact ? 16 : 18}
                                >
                                    {formatMonth(column)}
                                </text>
                            </g>
                        ))}
                        {scrubIndex === null ? null : (
                            <ChartGroup x={xOf(scrubIndex)} y={0}>
                                <path
                                    d={`M0 ${axisTop - 2}V${plotBottom}`}
                                    fill="none"
                                    stroke="var(--color-app-rule)"
                                    strokeDasharray="3 3"
                                    strokeWidth={1}
                                />
                            </ChartGroup>
                        )}
                        <ChartSeries
                            activeId={activeId}
                            chart={chart}
                            colorOf={colorOf}
                            compact={compact}
                            labelOf={labelOf}
                            mode={mode}
                            onChoose={choose}
                            onHover={setHoverId}
                            pointMap={pointMap}
                            scrubIndex={scrubIndex}
                            selectedId={selectedId}
                        />
                    </svg>
                    {labelItems.map((item) => {
                        const color = colorOf(item.series);
                        const selected = selectedId === item.series.id;
                        const lit = activeId === item.id || activeId === null;
                        const displaced = Math.abs(item.y - item.pointY) > 1;
                        const wantsLeader = mode === "amount" || displaced;
                        const inGutter = item.pointX >= plotRight - 1;
                        const leader = wantsLeader && inGutter;
                        const litOpacity = lit ? 1 : DIM;
                        const leaderOpacity = leader ? litOpacity : 0;
                        const startX = item.pointX + 5;
                        const bendX = Math.min(Math.max(plotRight + 12, startX), labelX - 12);
                        return (
                            <span key={item.id}>
                                {inGutter ? (
                                    <svg
                                        aria-hidden
                                        className="pointer-events-none absolute inset-0"
                                        data-rank-move
                                        height={height}
                                        // Drawn without being seen in the ranks, so it leaves from there with its name.
                                        style={{ overflow: "visible", opacity: leaderOpacity }}
                                        viewBox={`0 0 ${width} ${height}`}
                                        width={width}
                                    >
                                        <ChartPath
                                            d={`M${startX} ${item.pointY} H${bendX} L${labelX - 12} ${item.y}`}
                                            fill="none"
                                            stroke={color}
                                            strokeWidth={1}
                                        />
                                    </svg>
                                ) : null}
                                <RankLabel
                                    aria-pressed={selected}
                                    className="rounded-app-xs text-app-label text-app-ink absolute top-0 h-auto min-h-5 justify-between gap-2 px-0 py-0 text-left font-medium hover:bg-transparent focus-visible:bg-transparent"
                                    data-inspected={selected ? "true" : undefined}
                                    onClick={() => choose(item.id)}
                                    onPointerEnter={() => setHoverId(item.id)}
                                    onPointerLeave={() => setHoverId(null)}
                                    style={{
                                        color: wantsLeader && !leader ? color : undefined,
                                        left: labelX,
                                        width: width - labelX,
                                    }}
                                    type="button"
                                    variant="ghost"
                                    y={item.y - 10}
                                >
                                    <span className="min-w-0 truncate">{item.name}</span>
                                    <span className="dash-figure shrink-0 whitespace-nowrap">{item.amount}</span>
                                </RankLabel>
                            </span>
                        );
                    })}
                </ChartSpan>
                <span className="sr-only" id="insights-rank-hint">
                    {copy.keyboard.hint.value}
                </span>
                <table className="sr-only">
                    <caption>{ariaLabel}</caption>
                    <thead>
                        <tr>
                            <th scope="col">{dimensionLabel}</th>
                            {columns.map((column) => (
                                <th key={column.key} scope="col">
                                    {formatMonth(column)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {chart.visible.map((series) => (
                            <tr key={series.id}>
                                <th scope="row">{labelOf(series)}</th>
                                {series.values.map((value, index) => (
                                    <td key={columns[index]?.key ?? index}>
                                        {value === null ? "" : formatAmount(value)}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export interface RemainingListProps {
    colorOf: (series: RankSeries) => string;
    formatAmount: (value: number) => string;
    labelOf: (series: RankSeries) => string;
    onSelect: (id: string, column?: string) => void;
    remaining: readonly RankSeries[];
    selectedId: string | null;
}

export function RemainingList({ colorOf, formatAmount, labelOf, onSelect, remaining, selectedId }: RemainingListProps) {
    const copy = useIntlayer("dashboard-insights-breakdown");
    if (remaining.length === 0) {
        return null;
    }
    return (
        <section className="border-app-rule mt-6 border-t pt-3">
            <h3 className="text-app-title font-semibold">{copy.rest.title}</h3>
            <ul className="m-0 mt-1 list-none p-0">
                {remaining.map((series) => {
                    const selected = selectedId === series.id;
                    const value = lastValueOf(series);
                    return (
                        <li key={series.id}>
                            <Button
                                aria-pressed={selected}
                                className="hover:bg-app-hover grid min-h-9 w-full grid-cols-[1.5rem_auto_minmax(0,1fr)_auto] items-center gap-2 rounded-none px-0 text-left"
                                data-inspected={selected ? "true" : undefined}
                                onClick={() => onSelect(series.id)}
                                type="button"
                                variant="ghost"
                            >
                                <span className="text-muted-foreground text-app-label font-mono tabular-nums">
                                    {lastRankOf(series) ?? ""}
                                </span>
                                <span
                                    aria-hidden
                                    className="size-2 shrink-0 rounded-full"
                                    style={{ background: colorOf(series) }}
                                />
                                <span className="text-app-label min-w-0 truncate">{labelOf(series)}</span>
                                <span className="dash-figure text-app-label shrink-0 font-medium whitespace-nowrap">
                                    {formatAmount(value)}
                                </span>
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
