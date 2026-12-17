import { useMirror } from "@outlayr/shared/lifecycle";
import { useBox } from "@outlayr/shared/use-box";
import { useId, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

import { useViewport } from "@/lib/viewport";

import type { FlowDay, RunningNet } from "./model";

const STEPS = [1, 2, 2.5, 5, 10];
const DESKTOP_HEIGHT = 320;
const COMPACT_HEIGHT = 240;
const PLOT_TOP = 42;
const PLOT_TOP_COMPACT = 38;
const PLOT_BOTTOM_GAP = 38;
const TICK_FONT = 12;
const LABEL_FONT = 13;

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

function scaleOf(minValue: number, maxValue: number) {
    const min = Math.min(0, minValue);
    const max = Math.max(0, maxValue);
    if (max === min) {
        return { high: 1, low: 0, ticks: [0, 1] };
    }
    const rough = (max - min) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = (STEPS.find((each) => each * magnitude >= rough) ?? 10) * magnitude;
    const low = Math.floor(min / step) * step;
    let high = Math.ceil(max / step) * step;
    if (high === low) {
        high = low + step;
    }
    const count = Math.round((high - low) / step) + 1;
    const ticks = Array.from({ length: count }, (_, index) => Number((low + index * step).toFixed(10)));
    return { high, low, ticks };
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
    const scale = scaleOf(Math.min(...values, 0), Math.max(...values, 0));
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

function fillPathOf(linePath: string, flow: RunningNet, geometry: NetGeometry) {
    const [first] = flow.days;
    if (linePath === "" || flow.days.length === 0 || first === undefined) {
        return "";
    }
    return `${linePath}V${geometry.yZero}H${geometry.xOf(first.index)}Z`;
}

const dotRadiusOf = (active: boolean, compact: boolean) => {
    if (active) {
        return compact ? 5.5 : 7;
    }
    return compact ? 2.8 : 4.5;
};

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

function stepFrom(list: readonly FlowDay[], activeDay: string | null, by: 1 | -1) {
    if (list.length === 0) {
        return null;
    }
    const current = activeDay === null ? -1 : list.findIndex((day) => day.day === activeDay);
    if (current === -1) {
        return list[by === 1 ? 0 : list.length - 1]?.day ?? null;
    }
    return list[Math.min(Math.max(current + by, 0), list.length - 1)]?.day ?? null;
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
    const fillPath = fillPathOf(linePath, flow, geometry);
    const selectedValid = selectedDay !== null && flow.days.some((day) => day.day === selectedDay) ? selectedDay : null;
    const activeDay = hoverDay ?? cursorDay ?? selectedValid;
    const activePoint = flow.days.find((day) => day.day === activeDay) ?? null;
    const ticksToShow = tickIndicesOf(flow, selectedValid, geometry, incomeTracking);
    const spendDays = spendDaysOf(flow);
    const depositDays = incomeTracking ? depositDaysOf(flow) : [];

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
        setHoverDay(null);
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
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        let next: string | null = null;
        switch (event.key) {
            case "ArrowLeft": {
                next = stepFrom(spendDays, activeDay, -1);
                break;
            }
            case "ArrowRight": {
                next = stepFrom(spendDays, activeDay, 1);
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

    let callout: {
        anchor: "end" | "start";
        color: string;
        label: string;
        pointX: number;
        pointY: number;
        x: number;
        y: number;
    } | null = null;
    if (activePoint !== null && activePoint.entries.length > 0) {
        const [first] = activePoint.entries;
        const one = activePoint.entries.length === 1 && first !== undefined;
        const label = one
            ? `${first.merchant} ${formatSigned(-first.amount)}`
            : `${entriesLabel(activePoint.entries.length)} ${formatSigned(-activePoint.spent)}`;
        const color = one ? categoryColor(first.topId) : categoryColor(activePoint.topCategoryId);
        const pointX = xOf(activePoint.index);
        const pointY = yOf(valueOf(activePoint, incomeTracking));
        const anchor = pointX - 16 < plotLeft + 50 ? "start" : "end";
        callout = {
            anchor,
            color,
            label,
            pointX,
            pointY,
            x: anchor === "start" ? pointX + 12 : pointX - 8,
            y: Math.max(plotTop + 12, pointY - 46),
        };
    }
    const lastDay = flow.days.at(-1) ?? null;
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
                onKeyDown={onKeyDown}
                step={1}
                type="range"
                value={activeIndex}
            />
            <div className="relative" style={{ height }}>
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
                    {ticks.map((tick) => {
                        const y = yOf(tick);
                        return (
                            <g key={tick}>
                                <path
                                    d={`M${plotLeft} ${y}H${plotRight}`}
                                    fill="none"
                                    stroke={tick === 0 ? "var(--color-app-muted)" : "var(--color-app-rule)"}
                                    strokeDasharray={tick === 0 && !compact ? "3 4" : undefined}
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
                                    y={y + 4}
                                >
                                    {formatAmount(tick)}
                                </text>
                            </g>
                        );
                    })}
                    {fillPath === "" ? null : (
                        <path
                            d={fillPath}
                            data-flow-net="fill"
                            fill="color-mix(in oklab, var(--color-app-ink) 6%, var(--color-app-bg))"
                        />
                    )}
                    {linePath === "" ? null : (
                        <path
                            d={linePath}
                            data-flow-net="line"
                            fill="none"
                            pathLength={1}
                            stroke="var(--color-app-ink)"
                            strokeLinejoin="round"
                            strokeWidth={2.5}
                        />
                    )}
                    {flow.days.map((day) => {
                        if (!incomeTracking || day.deposit === null) {
                            return null;
                        }
                        const x = xOf(day.index);
                        const markerY = yOf(valueOf(day, incomeTracking));
                        const sourceName =
                            flow.salary && day.deposit.sources.length === 1 ? (day.deposit.sources[0]?.name ?? "") : "";
                        const label = `${sourceName === "" ? "" : `${sourceName} `}${formatSigned(day.deposit.amount)}`;
                        const nearRight = x > plotRight - 70;
                        return (
                            <g key={`deposit-${day.day}`}>
                                <text
                                    fill="var(--color-app-ink)"
                                    style={{
                                        fontFamily: "var(--font-mono)",
                                        fontSize: LABEL_FONT,
                                        fontWeight: 500,
                                    }}
                                    textAnchor={nearRight ? "end" : "start"}
                                    x={nearRight ? plotRight : x}
                                    y={plotTop - 16}
                                >
                                    {label}
                                </text>
                                <path
                                    d={`M${x} ${plotTop - 2}V${Math.max(plotTop, markerY - 9)}`}
                                    fill="none"
                                    stroke="var(--color-app-muted)"
                                    strokeDasharray="3 4"
                                    strokeWidth={1}
                                />
                            </g>
                        );
                    })}
                    {flow.days.map((day) => (
                        <circle
                            cx={xOf(day.index)}
                            cy={yOf(valueOf(day, incomeTracking))}
                            data-flow-net="dot"
                            fill={
                                day.topCategoryId === null ? "var(--color-app-muted)" : categoryColor(day.topCategoryId)
                            }
                            key={`day-${day.day}`}
                            r={dotRadiusOf(activeDay === day.day, compact)}
                            stroke="var(--color-app-bg)"
                            strokeWidth={1.6}
                        />
                    ))}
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
                                    fontFamily: "var(--font-mono)",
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
                                fontFamily: "var(--font-mono)",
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
                    {callout === null ? null : (
                        <g>
                            <path
                                d={`M${callout.pointX} ${callout.pointY - 10}V${callout.y + 6}`}
                                fill="none"
                                stroke={callout.color}
                                strokeWidth={1}
                            />
                            <text
                                fill={callout.color}
                                style={{
                                    fontFamily: "var(--font-mono)",
                                    fontSize: LABEL_FONT,
                                    fontWeight: 500,
                                }}
                                textAnchor={callout.anchor}
                                x={callout.x}
                                y={callout.y}
                            >
                                {callout.label}
                            </text>
                        </g>
                    )}
                </svg>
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
                            <td>{formatAmount(valueOf(day, incomeTracking))}</td>
                            <td>{formatAmount(day.spent)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
