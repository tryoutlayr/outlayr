import { useEventListener } from "@outlayr/shared/lifecycle";
import { useBox } from "@outlayr/shared/use-box";
import { useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactNode, TouchEvent } from "react";

import type { PacePoint } from "./pace";
import { monotonePath, paceGeometry } from "./pace-geometry";
import type { CurvePoint, PaceGeometry } from "./pace-geometry";

const HEADROOM = 1.18;
const END_LABEL_GAP = 8;
const END_LABEL_INSET = 2;
const END_LABEL_ASCENT = 12;
const END_LABEL_LINE = 14;
const END_LABEL_HEIGHT = END_LABEL_ASCENT + END_LABEL_LINE + 3;
const END_LABEL_ABOVE = END_LABEL_HEIGHT + 1;
const END_LABEL_STACK_GAP = 8;
const CALLOUT_STEM = 20;
const MONO_CHAR_WIDTH = 7.5;
const MIN_LABEL_CHARS = 4;
const MAX_LABEL_CHARS = 14;
const MAX_CALLOUT_CHARS = 14;
const TICK_GAP = 12;
const TICK_TEXT_OFFSET = 8;
const TOOLTIP_OFFSET = 10;
const TOOLTIP_TRANSITION = "transform 400ms ease";
const REDUCE_MOTION = "(prefers-reduced-motion: reduce)";
const SVG_ACCESSIBILITY = { role: "application", tabIndex: 0 };

export interface AnnotationCallout {
    amount: string;
    day: string;
    label: string;
    point: PacePoint;
}

export interface EndAnnotation {
    amount: string;
    name: string;
    value: number;
}

interface PaceConfigEntry {
    color?: string;
    label?: ReactNode;
}

type PaceConfig = Record<string, PaceConfigEntry>;

interface PacePlotProps {
    callouts: readonly AnnotationCallout[];
    compare: boolean;
    config: PaceConfig;
    current: EndAnnotation | null;
    formatAmount: (value: number) => string;
    formatDay: (day: string) => string;
    /** `before` is the previous tick shown, so a tick names its month when the month turns. */
    formatTick: (value: string, before: string | undefined) => string;
    lastDay: string;
    lastValue: number;
    points: PacePoint[];
    previous: EndAnnotation | null;
    ticks: string[];
}

interface HoverState {
    active: boolean;
    index: number | null;
    y: number;
}

interface KeyboardState {
    active: boolean;
    index: number | null;
}

function subscribeReducedMotion(onChange: () => void) {
    const query = window.matchMedia(REDUCE_MOTION);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

function useReducedMotion() {
    return useSyncExternalStore(
        subscribeReducedMotion,
        () => window.matchMedia(REDUCE_MOTION).matches,
        () => true
    );
}

function indexWithin(index: number | null, count: number) {
    if (index === null || count === 0) {
        return null;
    }
    return Math.min(Math.max(index, 0), count - 1);
}

function labelWidth(label: string) {
    return label.length * MONO_CHAR_WIDTH;
}

/** Keeps the first and last ticks and every middle one that clears its neighbours. */
function fitTicks(
    candidates: readonly string[],
    xOf: (day: string) => number | undefined,
    format: PacePlotProps["formatTick"]
) {
    const labels = new Map<string, string>();
    const [first] = candidates;
    const last = candidates.at(-1);
    if (first === undefined || last === undefined) {
        return labels;
    }
    const firstLabel = format(first, undefined);
    labels.set(first, firstLabel);
    if (last === first) {
        return labels;
    }
    const firstX = xOf(first);
    const lastX = xOf(last);
    let before = first;
    if (firstX !== undefined && lastX !== undefined) {
        // The first label starts at its day and the last ends at its day (see PaceTick); the last is
        // sized as if it named its month, the longest it can get.
        const lastLeft = lastX - labelWidth(format(last, undefined));
        let right = firstX + labelWidth(firstLabel);
        for (const day of candidates.slice(1, -1)) {
            const x = xOf(day);
            const label = format(day, before);
            const half = labelWidth(label) / 2;
            if (x !== undefined && x - half >= right + TICK_GAP && x + half <= lastLeft - TICK_GAP) {
                labels.set(day, label);
                right = x + half;
                before = day;
            }
        }
    }
    labels.set(last, format(last, before));
    return labels;
}

function truncate(text: string, max: number) {
    if (text.length <= max) {
        return text;
    }
    return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function PaceTick({
    anchor,
    label,
    x,
    y,
}: {
    anchor: "start" | "middle" | "end";
    label: string;
    x: number;
    y: number;
}) {
    return (
        <text
            className="text-app-caption"
            fill="var(--color-app-muted)"
            style={{ fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}
            textAnchor={anchor}
            x={x}
            y={y}
        >
            <tspan x={x} dy="0.71em">
                {label}
            </tspan>
        </text>
    );
}

function PaceXAxisTicks({
    format,
    geometry,
    ticks,
}: {
    format: PacePlotProps["formatTick"];
    geometry: PaceGeometry;
    ticks: readonly string[];
}) {
    const entries = [...fitTicks(ticks, geometry.xOf, format)];
    const y = geometry.plot.y + geometry.plot.height + TICK_TEXT_OFFSET;
    return (
        <>
            {entries.map(([value, label], index) => {
                const x = geometry.xOf(value);
                if (x === undefined) {
                    return null;
                }
                let anchor: "end" | "middle" | "start" = "middle";
                if (index === 0) {
                    anchor = "start";
                } else if (index === entries.length - 1) {
                    anchor = "end";
                }
                return <PaceTick anchor={anchor} key={value} label={label} x={x} y={y} />;
            })}
        </>
    );
}

function CalloutAnnotation({
    anchor,
    callout,
    x,
    y,
}: {
    anchor: "start" | "middle" | "end";
    callout: AnnotationCallout;
    x: number;
    y: number;
}) {
    const label = truncate(callout.label, MAX_CALLOUT_CHARS);
    return (
        <g data-callout={callout.day}>
            <line stroke="var(--color-app-strong)" strokeWidth={1} x1={x} x2={x} y1={y - CALLOUT_STEM} y2={y} />
            <text
                className="text-app-caption font-medium"
                fill="var(--color-app-ink)"
                textAnchor={anchor}
                x={x}
                y={y - CALLOUT_STEM - 4}
            >
                {label ? <tspan>{label}</tspan> : null}
                <tspan className="dash-figure font-normal" dx={label ? 4 : 0}>
                    {callout.amount}
                </tspan>
            </text>
        </g>
    );
}

function EndLabel({
    amount,
    name,
    tone,
    top,
    x,
}: {
    amount: string;
    name: string;
    tone: "current" | "previous";
    top: number;
    x: number;
}) {
    const nameY = top + END_LABEL_ASCENT;
    const amountY = nameY + END_LABEL_LINE;
    const fill = tone === "current" ? "var(--color-app-trace)" : "var(--color-app-muted)";
    return (
        <g>
            <text className="dash-figure text-app-caption" fill={fill} textAnchor="start" x={x} y={nameY}>
                {name}
            </text>
            <text className="dash-figure text-app-caption" fill={fill} textAnchor="start" x={x} y={amountY}>
                {amount}
            </text>
        </g>
    );
}

function PaceAnnotations({
    callouts,
    current,
    geometry,
    lastDay,
    previous,
}: {
    callouts: readonly AnnotationCallout[];
    current: EndAnnotation | null;
    geometry: PaceGeometry;
    lastDay: string;
    previous: EndAnnotation | null;
}) {
    const { plot, width, xOf, yOf } = geometry;
    if (!width) {
        return null;
    }
    const endX = xOf(lastDay);
    const available = endX === undefined ? 0 : width - endX - END_LABEL_GAP - END_LABEL_INSET;
    const labelChars = Math.max(MIN_LABEL_CHARS, Math.min(MAX_LABEL_CHARS, Math.floor(available / MONO_CHAR_WIDTH)));
    const previousY = previous ? yOf(previous.value) : undefined;
    const currentY = current ? yOf(current.value) : undefined;
    const currentHigher = previous !== null && current !== null && current.value > previous.value;
    const aboveY = currentHigher ? currentY : previousY;
    const belowY = currentHigher ? previousY : currentY;
    const plotTop = plot.y;
    const plotBottom = plot.y + plot.height;
    const clampTop = (top: number) => Math.min(Math.max(top, plotTop), plotBottom - END_LABEL_HEIGHT);
    let aboveTop = aboveY === undefined ? undefined : aboveY - END_LABEL_ABOVE;
    let belowTop = belowY;
    if (aboveTop !== undefined && belowTop !== undefined) {
        const gap = belowTop - (aboveTop + END_LABEL_HEIGHT);
        if (gap < END_LABEL_STACK_GAP) {
            const push = (END_LABEL_STACK_GAP - gap) / 2;
            aboveTop -= push;
            belowTop += push;
        }
        aboveTop = clampTop(aboveTop);
        belowTop = clampTop(belowTop);
        const needed = aboveTop + END_LABEL_HEIGHT + END_LABEL_STACK_GAP;
        if (belowTop < needed) {
            belowTop = Math.min(plotBottom - END_LABEL_HEIGHT, needed);
            if (belowTop < needed) {
                aboveTop = Math.max(plotTop, belowTop - END_LABEL_HEIGHT - END_LABEL_STACK_GAP);
            }
        }
    } else if (aboveTop !== undefined) {
        aboveTop = clampTop(aboveTop);
    } else if (belowTop !== undefined) {
        belowTop = clampTop(belowTop);
    }
    const previousTop = currentHigher ? belowTop : aboveTop;
    const currentTop = currentHigher ? aboveTop : belowTop;

    return (
        <g className="pointer-events-none">
            {endX !== undefined && previous && previousTop !== undefined ? (
                <EndLabel
                    amount={previous.amount}
                    name={truncate(previous.name, labelChars)}
                    tone="previous"
                    top={previousTop}
                    x={endX + END_LABEL_GAP}
                />
            ) : null}
            {endX !== undefined && current && currentTop !== undefined ? (
                <EndLabel
                    amount={current.amount}
                    name={truncate(current.name, labelChars)}
                    tone="current"
                    top={currentTop}
                    x={endX + END_LABEL_GAP}
                />
            ) : null}
            {callouts.map((callout) => {
                const x = xOf(callout.point.day);
                const y = yOf(callout.point.spent);
                if (x === undefined || y === undefined) {
                    return null;
                }
                // Mono width overestimates the sans label, so a centred callout that fits really does.
                const half = labelWidth(`${truncate(callout.label, MAX_CALLOUT_CHARS)} ${callout.amount}`) / 2;
                let anchor: "start" | "middle" | "end" = "middle";
                if (x - half < 0 || x + half > width) {
                    anchor = x + half * 2 <= width ? "start" : "end";
                }
                return <CalloutAnnotation anchor={anchor} callout={callout} key={callout.day} x={x} y={y} />;
            })}
        </g>
    );
}

function linePointsOf(points: readonly PacePoint[], geometry: PaceGeometry, key: "previous" | "spent"): CurvePoint[] {
    const curve: CurvePoint[] = [];
    for (const [index, point] of points.entries()) {
        const x = geometry.xAt(index);
        const y = geometry.yOf(point[key]);
        if (x !== undefined && y !== undefined) {
            curve.push({ x, y });
        }
    }
    return curve;
}

function PaceLine({
    dash,
    points,
    stroke,
    strokeWidth,
}: {
    dash?: string;
    points: readonly CurvePoint[];
    stroke: string;
    strokeWidth: number;
}) {
    if (points.length === 0) {
        return null;
    }
    if (points.length === 1) {
        const [only] = points;
        if (only === undefined) {
            return null;
        }
        return (
            <circle
                cx={only.x}
                cy={only.y}
                fill="#fff"
                r={3}
                stroke={stroke}
                strokeDasharray={dash}
                strokeWidth={strokeWidth}
            />
        );
    }
    return (
        <path d={monotonePath(points)} fill="none" stroke={stroke} strokeDasharray={dash} strokeWidth={strokeWidth} />
    );
}

function PaceTooltipCard({
    compare,
    config,
    formatAmount,
    formatDay,
    point,
}: {
    compare: boolean;
    config: PaceConfig;
    formatAmount: (value: number) => string;
    formatDay: (day: string) => string;
    point: PacePoint;
}) {
    const rows = [
        ...(compare
            ? [
                  {
                      caption: formatDay(point.priorDay),
                      color: "var(--color-app-ghost)",
                      key: "previous",
                      label: config.previous?.label ?? "previous",
                      value: formatAmount(point.previous),
                  },
              ]
            : []),
        {
            caption: formatDay(point.day),
            color: "var(--color-app-trace)",
            key: "spent",
            label: config.spent?.label ?? "spent",
            value: formatAmount(point.spent),
        },
    ];
    return (
        <div className="border-app-strong bg-app-float text-app-ink rounded-app-lg grid min-w-36 items-start gap-1.5 border px-2.5 py-1.5 shadow-(--shadow-app-popover)">
            <div className="grid gap-1.5">
                {rows.map((row) => (
                    <div className="flex w-full flex-wrap items-center gap-2" key={row.key}>
                        <div className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: row.color }} />
                        <div className="flex flex-1 items-center justify-between gap-x-4 leading-none">
                            <div className="grid min-w-0 gap-1.5">
                                <span className="text-app-muted">
                                    <span className="flex flex-col gap-0.5">
                                        <span>{row.label}</span>
                                        <span className="dash-figure text-app-caption">{row.caption}</span>
                                    </span>
                                </span>
                            </div>
                            <span className="text-app-ink dash-figure font-medium whitespace-nowrap">{row.value}</span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function tooltipShift(coordinate: number, size: number, offset: number, viewStart: number, viewSize: number) {
    const negative = coordinate - size - Math.max(offset, 0);
    const positive = coordinate + offset;
    if (positive + size > viewStart + viewSize) {
        return Math.max(negative, viewStart);
    }
    return Math.max(positive, viewStart);
}

function usePaceInteraction(days: readonly string[], points: readonly PacePoint[], geometry: PaceGeometry) {
    const [hover, setHover] = useState<HoverState>({ active: false, index: null, y: 0 });
    const [keyboard, setKeyboard] = useState<KeyboardState>({ active: false, index: null });
    const { plot } = geometry;
    const keyboardIndex = indexWithin(keyboard.index, days.length);
    const activeHoverIndex = hover.active ? indexWithin(hover.index, days.length) : null;
    const activeKeyboardIndex = keyboard.active ? keyboardIndex : null;
    const activeIndex = activeHoverIndex ?? activeKeyboardIndex;
    const keyboardY = (plot.y + geometry.height) / 2;
    const coordinateIndex =
        activeHoverIndex ?? (keyboard.active ? keyboardIndex : indexWithin(hover.index, days.length));
    const coordinateX = coordinateIndex === null ? undefined : geometry.xAt(coordinateIndex);
    let coordinateY = hover.y;
    if (activeHoverIndex === null && keyboard.active) {
        coordinateY = keyboardY;
    }
    const coordinate = coordinateX === undefined ? undefined : { x: coordinateX, y: coordinateY };
    const activePoint = points[activeIndex ?? -1];
    const active = activePoint !== undefined && coordinate !== undefined;
    const [dismissedAt, setDismissedAt] = useState<CurvePoint | null>(null);
    if (dismissedAt !== null && (dismissedAt.x !== coordinateX || dismissedAt.y !== coordinateY)) {
        setDismissedAt(null);
    }

    // On the document: the pointer can show the tooltip while focus is elsewhere.
    useEventListener(
        (listener: (event: globalThis.KeyboardEvent) => void) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event) => {
            if (event.key === "Escape" && active) {
                setDismissedAt({ x: coordinate.x, y: coordinate.y });
            }
        }
    );

    const hoverAt = (clientX: number, clientY: number, target: SVGSVGElement) => {
        const rect = target.getBoundingClientRect();
        const scaleX = rect.width > 0 ? rect.width / geometry.width : 1;
        const scaleY = rect.height > 0 ? rect.height / geometry.height : 1;
        const x = Math.round((clientX - rect.left) / scaleX);
        const y = Math.round((clientY - rect.top) / scaleY);
        const inside = x >= plot.x && x <= plot.x + plot.width && y >= plot.y && y <= plot.y + plot.height;
        if (inside) {
            const index = geometry.nearestIndex(x);
            if (days[index] !== undefined) {
                setHover((last) =>
                    last.active && last.index === index && last.y === y ? last : { active: true, index, y }
                );
                return;
            }
        }
        setHover((last) => (last.active ? { ...last, active: false } : last));
    };
    const hideHover = () => {
        setHover((last) => (last.active ? { ...last, active: false } : last));
    };
    const focusChart = () => {
        if (days.length === 0) {
            return;
        }
        setKeyboard((last) => {
            const index = indexWithin(last.index, days.length) ?? 0;
            return last.active && last.index === index ? last : { active: true, index };
        });
    };
    const blurChart = () => {
        setKeyboard((last) => (last.active ? { ...last, active: false } : last));
    };
    const keyDownOnChart = (event: KeyboardEvent<SVGSVGElement>) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            const currentIndex = indexWithin(keyboard.index, days.length);
            if (currentIndex === null) {
                return;
            }
            const next = currentIndex + (event.key === "ArrowRight" ? 1 : -1);
            if (next < 0 || next >= days.length) {
                return;
            }
            setKeyboard({ active: true, index: next });
            return;
        }
        if (event.key === "Enter") {
            const currentIndex = indexWithin(keyboard.index, days.length);
            if (currentIndex !== null) {
                setKeyboard((last) => ({ active: !last.active, index: currentIndex }));
            }
        }
    };
    const onMouse = (event: MouseEvent<SVGSVGElement>) => {
        hoverAt(event.clientX, event.clientY, event.currentTarget);
    };
    const onPointer = (event: PointerEvent<SVGSVGElement>) => {
        hoverAt(event.clientX, event.clientY, event.currentTarget);
    };
    const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
        if (event.pointerType === "mouse") {
            return;
        }
        hoverAt(event.clientX, event.clientY, event.currentTarget);
    };
    const onTouch = (event: TouchEvent<SVGSVGElement>) => {
        const touch = event.touches.item(0);
        if (touch !== null) {
            hoverAt(touch.clientX, touch.clientY, event.currentTarget);
        }
    };

    return {
        active,
        activePoint,
        coordinate,
        dismissed: dismissedAt !== null,
        handlers: {
            onBlur: blurChart,
            onFocus: focusChart,
            onKeyDown: keyDownOnChart,
            onMouseEnter: onMouse,
            onMouseLeave: hideHover,
            onMouseMove: onMouse,
            onPointerDown,
            onPointerMove: onPointer,
            onTouchMove: onTouch,
            onTouchStart: onTouch,
        },
    };
}

export function PacePlot({
    callouts,
    compare,
    config,
    current,
    formatAmount,
    formatDay,
    formatTick,
    lastDay,
    lastValue,
    points,
    previous,
    ticks,
}: PacePlotProps) {
    const [ref, box] = useBox<HTMLDivElement>();
    const prefersReducedMotion = useReducedMotion();
    const [tooltipBox, setTooltipBox] = useState({ height: 0, width: 0 });
    const days = points.map((point) => point.day);
    const maxValue = Math.max(...points.map((point) => Math.max(point.spent, point.previous)), 1);
    const ceiling = maxValue * HEADROOM;
    const { height, width } = box;
    const geometry = paceGeometry(days, width, height, ceiling);
    const { plot, xOf, yOf } = geometry;
    const { active, activePoint, coordinate, dismissed, handlers } = usePaceInteraction(days, points, geometry);
    const spentPoints = linePointsOf(points, geometry, "spent");
    const previousPoints = compare ? linePointsOf(points, geometry, "previous") : [];
    const activeY = yOf(activePoint?.spent ?? Number.NaN);
    const lastX = xOf(lastDay);
    const lastY = yOf(lastValue);
    const placed =
        active && coordinate !== undefined && tooltipBox.width > 0 && tooltipBox.height > 0
            ? {
                  x: tooltipShift(coordinate.x, tooltipBox.width, TOOLTIP_OFFSET, plot.x, plot.width),
                  y: tooltipShift(coordinate.y, tooltipBox.height, TOOLTIP_OFFSET, plot.y, plot.height),
              }
            : undefined;
    const tooltipContent =
        active && activePoint !== undefined ? (
            <PaceTooltipCard
                compare={compare}
                config={config}
                formatAmount={formatAmount}
                formatDay={formatDay}
                point={activePoint}
            />
        ) : null;
    const measureTooltip = (node: HTMLDivElement | null) => {
        if (node === null) {
            return;
        }
        if (tooltipContent === null) {
            if (tooltipBox.height !== 0 || tooltipBox.width !== 0) {
                setTooltipBox({ height: 0, width: 0 });
            }
            return;
        }
        const rect = node.getBoundingClientRect();
        if (Math.abs(rect.height - tooltipBox.height) > 1 || Math.abs(rect.width - tooltipBox.width) > 1) {
            setTooltipBox({ height: rect.height, width: rect.width });
        }
    };
    const tooltipStyle: CSSProperties = {
        left: 0,
        pointerEvents: "none",
        position: "absolute",
        top: 0,
        transition: active && !prefersReducedMotion ? TOOLTIP_TRANSITION : undefined,
        transform: placed === undefined ? undefined : `translate(${placed.x}px, ${placed.y}px)`,
        visibility: active && !dismissed && placed !== undefined ? "visible" : "hidden",
    };

    return (
        <div
            className="rounded-app-sm has-[svg:focus-visible]:outline-app-tint relative flex h-full w-full justify-center has-[svg:focus-visible]:outline-2 has-[svg:focus-visible]:outline-offset-2 [&_svg]:outline-hidden"
            data-slot="chart"
            ref={ref}
        >
            {width > 0 && height > 0 ? (
                <div className="relative" style={{ cursor: "default", height, width }}>
                    <div ref={measureTooltip} style={tooltipStyle} tabIndex={-1}>
                        {tooltipContent}
                    </div>
                    <svg
                        {...SVG_ACCESSIBILITY}
                        {...handlers}
                        height={height}
                        style={{ width: "100%", height: "100%", display: "block" }}
                        viewBox={`0 0 ${width} ${height}`}
                        width={width}
                    >
                        <PaceAnnotations
                            callouts={callouts}
                            current={current}
                            geometry={geometry}
                            lastDay={lastDay}
                            previous={previous}
                        />
                        {lastX === undefined ? null : (
                            <line
                                fill="none"
                                stroke="var(--color-app-ghost)"
                                strokeDasharray="3 4"
                                strokeWidth={1}
                                x1={lastX}
                                x2={lastX}
                                y1={plot.y + plot.height}
                                y2={plot.y}
                            />
                        )}
                        {compare ? (
                            <PaceLine
                                dash="4 4"
                                points={previousPoints}
                                stroke="var(--color-app-ghost)"
                                strokeWidth={1.5}
                            />
                        ) : null}
                        <PaceLine points={spentPoints} stroke="var(--color-app-trace)" strokeWidth={2} />
                        <line
                            fill="none"
                            stroke="var(--color-app-rule)"
                            strokeWidth={1}
                            x1={plot.x}
                            x2={plot.x + plot.width}
                            y1={plot.y + plot.height}
                            y2={plot.y + plot.height}
                        />
                        {lastX === undefined || lastY === undefined ? null : (
                            <circle
                                cx={lastX}
                                cy={lastY}
                                fill="var(--color-app-trace)"
                                r={4}
                                stroke="var(--color-app-bg)"
                                strokeWidth={2}
                            />
                        )}
                        {active && coordinate !== undefined ? (
                            <path
                                d={`M${coordinate.x},${plot.y}L${coordinate.x},${plot.y + plot.height}`}
                                fill="none"
                                pointerEvents="none"
                                stroke="var(--color-app-rule)"
                                strokeDasharray="3 3"
                                strokeWidth={1}
                            />
                        ) : null}
                        {active && coordinate !== undefined && activeY !== undefined ? (
                            <circle
                                cx={coordinate.x}
                                cy={activeY}
                                fill="var(--color-app-trace)"
                                r={3}
                                stroke="var(--color-app-bg)"
                                strokeWidth={2}
                            />
                        ) : null}
                        <PaceXAxisTicks format={formatTick} geometry={geometry} ticks={ticks} />
                    </svg>
                </div>
            ) : null}
        </div>
    );
}
