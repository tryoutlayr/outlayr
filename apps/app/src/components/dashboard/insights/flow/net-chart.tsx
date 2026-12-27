import { useMirror } from "@outlayr/shared/lifecycle";
import { useBox } from "@outlayr/shared/use-box";
import { Fragment, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

import { ChartGroup, ChartPath, placeDots, useChartAnimated } from "@/components/ui/chart-motion";
import { outlineOf } from "@/components/ui/chart-outline";
import { ChartProbe, lensReach } from "@/components/ui/chart-probe";
import { NEARLY_GONE } from "@/lib/dissolve";
import { useViewport } from "@/lib/viewport";

import { niceScale } from "../parts";
import { stepKey } from "./model";
import type { FlowDay, RunningNet } from "./model";

const DESKTOP_HEIGHT = 320;
const COMPACT_HEIGHT = 240;
const PLOT_TOP = 42;
const PLOT_TOP_COMPACT = 38;
const PLOT_BOTTOM_GAP = 38;
const TICK_FONT = 12;
const LABEL_FONT = 13;
const LABEL_LIFT = 16;

interface NetGeometry {
    compact: boolean;
    height: number;
    plotBottom: number;
    plotLeft: number;
    plotRight: number;
    plotTop: number;
    ticks: number[];
    width: number;
    xOf: (index: number) => number;
    yOf: (value: number) => number;
    yZero: number;
}

const valueOf = (day: FlowDay, incomeTracking: boolean) => (incomeTracking ? day.net : day.cumulativeSpent);

function geometryOf(flow: RunningNet, incomeTracking: boolean, width: number): NetGeometry {
    const compact = width < 560;
    const height = compact ? COMPACT_HEIGHT : DESKTOP_HEIGHT;
    const plotLeft = compact ? 52 : 56;
    const plotRight = Math.max(plotLeft + 80, width - (compact ? 56 : 78));
    const plotTop = compact ? PLOT_TOP_COMPACT : PLOT_TOP;
    const plotBottom = height - PLOT_BOTTOM_GAP;
    const values = flow.days.map((day) => valueOf(day, incomeTracking));
    // The axis uses whole currency units, so fractional steps would repeat labels.
    const scale = niceScale(Math.min(...values, 0), Math.max(...values, 0), 1);
    const count = flow.days.length;
    const xOf = (index: number) => (count <= 1 ? plotLeft : plotLeft + (index / (count - 1)) * (plotRight - plotLeft));
    const yOf = (value: number) =>
        plotBottom - ((value - scale.low) / (scale.high - scale.low)) * (plotBottom - plotTop);
    return {
        compact,
        height,
        plotBottom,
        plotLeft,
        plotRight,
        plotTop,
        ticks: scale.ticks,
        width,
        xOf,
        yOf,
        yZero: yOf(0),
    };
}

function linePathOf(flow: RunningNet, incomeTracking: boolean, geometry: NetGeometry) {
    const { xOf, yOf, yZero } = geometry;
    const [first] = flow.days;
    if (first === undefined) {
        return "";
    }
    let path = `M${xOf(0)} ${yZero}V${yOf(valueOf(first, incomeTracking))}`;
    for (const day of flow.days.slice(1)) {
        path += `H${xOf(day.index)}V${yOf(valueOf(day, incomeTracking))}`;
    }
    return path;
}

/** The line starts on zero, so closing the path from its last day draws the floor. */
const fillPathOf = (line: string) => `${line}V${outlineOf(line).points[0]?.y ?? 0}Z`;

/** Where each day sits on the drawn steps: the end of every climb. */
const dayPointsOf = (line: string) => outlineOf(line).points.filter((_, index) => index % 2 === 1);

/**
 * The marker's place on the drawn steps. Each day spends the end of its share of the trip on the step itself, so a
 * scrub climbs the line instead of jumping between two heights.
 */
function stepPoint(line: string, position: number) {
    const days = dayPointsOf(line);
    const index = Math.min(Math.max(position, 0), days.length - 1);
    const from = days[Math.floor(index)] ?? { x: 0, y: 0 };
    const to = days[Math.floor(index) + 1] ?? from;
    const corner = from.y === to.y ? 1 : 0.7;
    const share = index - Math.floor(index);
    return {
        x: from.x + (to.x - from.x) * Math.min(1, share / corner),
        y: from.y + (to.y - from.y) * Math.max(0, (share - corner) / 0.3),
    };
}

function tickIndicesOf(flow: RunningNet, selectedDay: string | null, geometry: NetGeometry, includeDeposits: boolean) {
    const count = flow.days.length;
    if (count === 0) {
        return [];
    }
    const priority: number[] = [];
    const push = (index: number) => {
        if (index >= 0 && index < count && !priority.includes(index)) {
            priority.push(index);
        }
    };
    push(0);
    push(count - 1);
    if (includeDeposits) {
        for (const day of flow.days) {
            if (day.deposit !== null) {
                push(day.index);
            }
        }
    }
    if (selectedDay !== null) {
        const index = flow.days.findIndex((day) => day.day === selectedDay);
        if (index !== -1) {
            push(index);
        }
    }
    for (let index = 7; index < count - 1; index += 7) {
        push(index);
    }
    const gap = geometry.compact ? 96 : 48;
    const kept: number[] = [];
    for (const index of priority) {
        const x = geometry.xOf(index);
        if (kept.every((other) => Math.abs(geometry.xOf(other) - x) >= gap)) {
            kept.push(index);
        }
    }
    return kept.toSorted((a, b) => a - b);
}

function spendDaysOf(flow: RunningNet) {
    return flow.days.filter((day) => day.entries.length > 0);
}

function depositMarkers(
    flow: RunningNet,
    days: FlowDay[],
    { plotRight, plotTop, width: chartWidth, xOf, yOf }: NetGeometry,
    format: (value: number) => string
) {
    const clear = lensReach(chartWidth) + 8;
    let nextLeft = 0;
    return days.flatMap((day) => {
        if (day.deposit === null) {
            return [];
        }
        const x = xOf(day.index);
        const source = flow.salary && day.deposit.sources.length === 1 ? day.deposit.sources[0]?.name : "";
        const amount = format(day.deposit.amount);
        const full = source ? `${source} ${amount}` : amount;
        // Reserve a monospace label and a gap. Long payee names yield to the amount on small screens.
        const label = full.length * LABEL_FONT > plotRight ? amount : full;
        const width = label.length * LABEL_FONT * 0.7;
        const labelX = Math.max(0, Math.min(x, plotRight - width));
        const fits = labelX >= nextLeft;
        if (fits) {
            nextLeft = labelX + width + 12;
        }
        // The lens reaches the amounts when the line runs high, so the one being read steps beside it.
        const read = { text: label, x: labelX };
        if (yOf(day.net) - clear < plotTop - LABEL_LIFT) {
            const room = Math.max(x - clear, chartWidth - x - clear);
            read.text = width <= room ? label : amount;
            const readWidth = read.text.length * LABEL_FONT * 0.7;
            read.x = x + clear + readWidth <= chartWidth ? x + clear : Math.max(0, x - clear - readWidth);
        }
        return [{ day, x, label, labelX, read, fits }];
    });
}

function depositDaysOf(flow: RunningNet) {
    return flow.days.filter((day) => day.deposit !== null);
}

function nearestDayIndex(flow: RunningNet, clientX: number, rect: DOMRect, geometry: NetGeometry) {
    const count = flow.days.length;
    if (count === 0 || rect.width === 0) {
        return null;
    }
    const x = ((clientX - rect.left) / rect.width) * geometry.width;
    if (count === 1) {
        return 0;
    }
    const ratio = (x - geometry.plotLeft) / (geometry.plotRight - geometry.plotLeft);
    return Math.min(Math.max(Math.round(ratio * (count - 1)), 0), count - 1);
}

function jumpDeposit(list: readonly FlowDay[], activeDay: string | null, by: 1 | -1) {
    if (list.length === 0) {
        return null;
    }
    if (activeDay === null) {
        return list[by === 1 ? 0 : list.length - 1]?.day ?? null;
    }
    const ordered = by === 1 ? list : [...list].reverse();
    return ordered.find((day) => (by === 1 ? day.day > activeDay : day.day < activeDay))?.day ?? activeDay;
}

export interface RunningNetChartProps {
    activeLabel: string;
    categoryColor: (categoryId: string | null) => string;
    entriesLabel: (count: number) => string;
    flow: RunningNet;
    formatExact: (value: number) => string;
    formatAmount: (value: number) => string;
    formatDate: (day: string) => string;
    formatSigned: (value: number) => string;
    hint: string;
    incomeTracking: boolean;
    onClose: () => void;
    onSelect: (day: string) => void;
    selectedDay: string | null;
}

/** The period's running balance as a step line with payday guides and category dots. */
export function RunningNetChart({
    activeLabel,
    categoryColor,
    entriesLabel,
    flow,
    formatAmount,
    formatExact,
    formatDate,
    formatSigned,
    hint,
    incomeTracking,
    onClose,
    onSelect,
    selectedDay,
}: RunningNetChartProps) {
    const phone = useViewport({ below: 48 });
    const [ref, box] = useBox<HTMLDivElement>({ height: 0, width: phone ? 320 : 760 });
    const hintId = useId();
    const [hoverDay, setHoverDay] = useState<string | null>(null);
    const [cursorDay, setCursorDay] = useState<string | null>(selectedDay);
    useMirror([selectedDay], () => {
        setCursorDay(selectedDay);
    });
    const width = Math.max(box.width, phone ? 320 : 560);
    const geometry = geometryOf(flow, incomeTracking, width);
    const { compact, height, plotBottom, plotLeft, plotRight, plotTop, ticks, xOf, yOf } = geometry;
    const linePath = linePathOf(flow, incomeTracking, geometry);
    const area = useRef<SVGPathElement>(null);
    const dots = useRef<SVGGElement>(null);
    const drawn = useRef(linePath);
    const redraw = useRef<((line: string, moving: boolean) => void) | null>(null);
    const followLine = (line: string, moving: boolean) => {
        drawn.current = line;
        area.current?.setAttribute("d", fillPathOf(line));
        if (dots.current !== null) {
            placeDots(dots.current.children, dayPointsOf(line));
        }
        redraw.current?.(line, moving);
    };
    const selectedValid = selectedDay !== null && flow.days.some((day) => day.day === selectedDay) ? selectedDay : null;
    const activeDay = hoverDay ?? cursorDay ?? selectedValid;
    const activePoint = flow.days.find((day) => day.day === activeDay) ?? null;
    const ticksToShow = tickIndicesOf(flow, selectedValid, geometry, incomeTracking);
    const spendDays = spendDaysOf(flow);
    const depositDays = incomeTracking ? depositDaysOf(flow) : [];

    const dissolve = useChartAnimated() ? "opacity var(--duration-app-dissolve) var(--ease-app-dissolve)" : undefined;
    // Beside the right edge two deposits can write their amounts in the same place.
    const amountIn = dissolve && `${dissolve} ${NEARLY_GONE}ms`;
    const amountOut = dissolve && "opacity var(--duration-app-press) var(--ease-app-dissolve)";
    const markers = depositMarkers(flow, depositDays, geometry, formatSigned);

    const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
        const index = nearestDayIndex(flow, event.clientX, event.currentTarget.getBoundingClientRect(), geometry);
        if (index === null) {
            setHoverDay(null);
            return;
        }
        setHoverDay(flow.days[index]?.day ?? null);
    };
    const pin = (day: string | null) => {
        if (day === null) {
            return;
        }
        setCursorDay(day);
        onSelect(day);
    };
    const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
        const index = nearestDayIndex(flow, event.clientX, event.currentTarget.getBoundingClientRect(), geometry);
        const day = index === null ? null : (flow.days[index]?.day ?? null);
        if (day !== null) {
            const point = flow.days.find((each) => each.day === day);
            if (point !== undefined && (point.entries.length > 0 || point.deposit !== null)) {
                pin(day);
            }
        }
    };
    const spendDayKeys = spendDays.map((day) => day.day);
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        let next: string | null = null;
        switch (event.key) {
            case "ArrowLeft": {
                next = stepKey(spendDayKeys, activeDay, -1);
                break;
            }
            case "ArrowRight": {
                next = stepKey(spendDayKeys, activeDay, 1);
                break;
            }
            case "ArrowUp": {
                next = jumpDeposit(depositDays, activeDay, -1);
                break;
            }
            case "ArrowDown": {
                next = jumpDeposit(depositDays, activeDay, 1);
                break;
            }
            case "Home": {
                next = spendDays[0]?.day ?? null;
                break;
            }
            case "End": {
                next = spendDays.at(-1)?.day ?? null;
                break;
            }
            case "Enter":
            case " ": {
                if (activeDay !== null && activePoint !== null) {
                    event.preventDefault();
                    pin(activePoint.day);
                }
                return;
            }
            case "Escape": {
                event.preventDefault();
                onClose();
                return;
            }
            default: {
                return;
            }
        }
        if (next !== null) {
            event.preventDefault();
            setHoverDay(null);
            setCursorDay(next);
        }
    };

    const first = activePoint?.entries[0];
    let callout: string | null = null;
    if (activePoint && first) {
        callout =
            activePoint.entries.length === 1
                ? `${first.merchant} ${formatSigned(-first.amount)}`
                : `${entriesLabel(activePoint.entries.length)} ${formatSigned(-activePoint.spent)}`;
    }
    const lastDay = flow.days.at(-1) ?? null;
    const pictureKey = [
        ...flow.days.map((day) => `${day.day} ${valueOf(day, incomeTracking)} ${categoryColor(day.topCategoryId)}`),
        lastDay ? formatAmount(valueOf(lastDay, incomeTracking)) : "",
    ].join(",");
    const { days } = flow;
    const activeIndex =
        activeDay === null
            ? Math.max(days.length - 1, 0)
            : Math.max(
                  days.findIndex((day) => day.day === activeDay),
                  0
              );

    return (
        <div
            className="has-[input:focus-visible]:outline-app-tint rounded-app-sm min-w-0 outline-none has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2"
            ref={ref}
            style={{ touchAction: "pan-y" }}
        >
            <input
                aria-describedby={hintId}
                aria-label={activeLabel}
                className="sr-only"
                max={Math.max(days.length - 1, 0)}
                min={0}
                onChange={(event) => {
                    const day = days[Number(event.currentTarget.value)];
                    if (day !== undefined) {
                        setHoverDay(null);
                        setCursorDay(day.day);
                    }
                }}
                onBlur={() => setCursorDay(selectedDay)}
                onKeyDown={onKeyDown}
                step={1}
                type="range"
                value={activeIndex}
            />
            <div className="relative isolate" style={{ height }}>
                <svg
                    aria-hidden
                    className="block"
                    height={height}
                    onPointerDown={onPointerDown}
                    onPointerLeave={() => setHoverDay(null)}
                    onPointerMove={onPointerMove}
                    style={{ overflow: "visible", touchAction: "pan-y", width }}
                    viewBox={`0 0 ${width} ${height}`}
                    width={width}
                >
                    {ticks.map((tick) => (
                        <ChartGroup key={tick} x={0} y={yOf(tick)}>
                            <path
                                d={`M${plotLeft} 0H${plotRight}`}
                                fill="none"
                                stroke={tick === 0 ? "var(--color-app-muted)" : "var(--color-app-rule)"}
                                strokeDasharray={tick === 0 && !compact ? "3 4" : undefined}
                                strokeWidth={1}
                            />
                            <text
                                fill="var(--color-app-muted)"
                                style={{
                                    fontFamily: "var(--font-mono, monospace)",
                                    fontSize: TICK_FONT,
                                    fontWeight: 500,
                                }}
                                textAnchor="end"
                                x={plotLeft - 8}
                                y={4}
                            >
                                {formatAmount(tick)}
                            </text>
                        </ChartGroup>
                    ))}
                    {linePath === "" ? null : (
                        <path
                            d={fillPathOf(linePath)}
                            data-flow-net="fill"
                            fill="color-mix(in oklab, var(--color-app-ink) 6%, var(--color-app-bg))"
                            ref={area}
                        />
                    )}
                    {linePath === "" ? null : (
                        <ChartPath
                            d={linePath}
                            data-flow-net="line"
                            fill="none"
                            onDraw={followLine}
                            pathLength={1}
                            stroke="var(--color-app-ink)"
                            strokeLinejoin="round"
                            strokeWidth={2.5}
                        />
                    )}
                    {markers.map(({ day, x }) => {
                        const markerY = yOf(valueOf(day, incomeTracking));
                        return (
                            <g key={`deposit-${day.day}`}>
                                <ChartPath
                                    d={`M${x} ${plotTop - 2}V${Math.max(plotTop, markerY - 9)}`}
                                    fill="none"
                                    stroke="var(--color-app-muted)"
                                    strokeDasharray="3 4"
                                    strokeWidth={1}
                                />
                            </g>
                        );
                    })}
                    <g ref={dots}>
                        {flow.days.map((day) => (
                            <circle
                                cx={xOf(day.index)}
                                cy={yOf(valueOf(day, incomeTracking))}
                                data-flow-net="dot"
                                fill={
                                    day.topCategoryId === null
                                        ? "var(--color-app-muted)"
                                        : categoryColor(day.topCategoryId)
                                }
                                key={day.index}
                                r={compact ? 2.8 : 4.5}
                                stroke="var(--color-app-bg)"
                                strokeWidth={1.6}
                            />
                        ))}
                    </g>
                    {ticksToShow.map((index) => {
                        const day = flow.days[index];
                        if (day === undefined) {
                            return null;
                        }
                        return (
                            <text
                                fill={activeDay === day.day ? "var(--color-app-ink)" : "var(--color-app-muted)"}
                                key={`tick-${day.day}`}
                                style={{
                                    fontFamily: "var(--font-mono, monospace)",
                                    fontSize: TICK_FONT,
                                    fontWeight: 500,
                                }}
                                textAnchor="middle"
                                x={xOf(index)}
                                y={height - 12}
                            >
                                {formatDate(day.day)}
                            </text>
                        );
                    })}
                    {lastDay === null ? null : (
                        <text
                            fill="var(--color-app-ink)"
                            style={{
                                fontFamily: "var(--font-mono, monospace)",
                                fontSize: LABEL_FONT,
                                fontWeight: 500,
                            }}
                            textAnchor="start"
                            x={Math.min(xOf(lastDay.index) + 8, width - 6)}
                            y={Math.min(Math.max(yOf(valueOf(lastDay, incomeTracking)) + 4, plotTop + 8), plotBottom)}
                        >
                            {formatAmount(valueOf(lastDay, incomeTracking))}
                        </text>
                    )}
                </svg>
                {/* Outside the drawing, because the lens keeps showing the picture it took of it. */}
                {markers.map(({ day, x, label, labelX, read, fits }) => {
                    const named = fits && activeDay === null;
                    const active = activeDay === day.day;
                    // The same words in the same place stay as they are.
                    const amounts =
                        fits && label === read.text && labelX === read.x
                            ? [{ key: "idle", on: named || active, text: label, x: labelX }]
                            : [
                                  { key: "idle", on: named, text: fits ? label : "", x: labelX },
                                  { key: "read", on: active, text: read.text, x: read.x },
                              ];
                    return (
                        <Fragment key={day.day}>
                            {amounts.map((amount) => (
                                <span
                                    aria-hidden
                                    className="text-app-ink pointer-events-none absolute left-0 font-mono leading-none font-medium whitespace-nowrap"
                                    data-glass-skip=""
                                    key={amount.key}
                                    style={{
                                        fontSize: LABEL_FONT,
                                        opacity: amount.on ? 1 : 0,
                                        top: plotTop - LABEL_LIFT - 11,
                                        transition: amount.on ? amountIn : amountOut,
                                        translate: amount.x,
                                    }}
                                >
                                    {amount.text}
                                </span>
                            ))}
                            <span
                                aria-hidden
                                className="bg-app-income pointer-events-none absolute -left-[3.5px] size-[7px] rounded-full"
                                data-glass-skip=""
                                style={{
                                    opacity: named ? 0 : 1,
                                    top: plotTop - 11.5,
                                    transition: dissolve,
                                    translate: x,
                                }}
                            />
                        </Fragment>
                    );
                })}
                {flow.days.length ? (
                    <ChartProbe
                        active={activePoint !== null}
                        color={
                            activePoint?.topCategoryId
                                ? categoryColor(activePoint.topCategoryId)
                                : "var(--color-app-muted)"
                        }
                        lens={pictureKey}
                        magnify={activeDay !== selectedValid || hoverDay !== null}
                        plot={{ height: plotBottom - plotTop, width: plotRight - plotLeft, x: plotLeft, y: plotTop }}
                        pointAt={(x) =>
                            stepPoint(drawn.current, days.length > 1 ? (x - xOf(0)) / (xOf(1) - xOf(0)) : 0)
                        }
                        redrawRef={redraw}
                        width={width}
                        x={xOf(activePoint?.index ?? 0)}
                    >
                        {callout === null ? null : (
                            <div className="dash-figure border-app-strong bg-app-float text-app-ink rounded-app-lg text-app-label max-w-56 border px-2.5 py-1.5 font-medium wrap-anywhere shadow-(--shadow-app-popover)">
                                {callout}
                            </div>
                        )}
                    </ChartProbe>
                ) : null}
            </div>
            <span className="sr-only" id={hintId}>
                {hint}
            </span>
            <table className="sr-only">
                <caption>{activeLabel}</caption>
                <tbody>
                    {flow.days.map((day) => (
                        <tr key={day.day}>
                            <th scope="row">{formatDate(day.day)}</th>
                            <td>{formatExact(valueOf(day, incomeTracking))}</td>
                            <td>{formatExact(day.spent)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
