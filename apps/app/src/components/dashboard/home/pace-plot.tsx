import { useBox } from "@outlayr/shared/use-box";
import { useId } from "react";

import { cn } from "@/lib/utils";

import type { PacePoint } from "./pace";
import { labelWidth, PaceCallouts, placeCallouts, truncate } from "./pace-callouts";
import type { AnnotationCallout } from "./pace-callouts";
import { Fade, usePresence } from "./pace-fade";
import {
    areaPath,
    END_LABEL_ASCENT,
    END_LABEL_HEIGHT,
    END_LABEL_LINE,
    monotoneCurve,
    paceGeometry,
} from "./pace-geometry";
import type { CurvePoint, PaceCurve, PaceGeometry } from "./pace-geometry";
import { PaceLens, usePaceLens } from "./pace-lens";
import type { PaceReading } from "./pace-lens";
import { usePaceMorph } from "./pace-morph";

const HEADROOM = 1.18;
const END_LABEL_GAP = 8;
const END_LABEL_INSET = 2;
const END_LABEL_ABOVE = END_LABEL_HEIGHT + 1;
const END_LABEL_STACK_GAP = 8;
const MONO_CHAR_WIDTH = 7.5;
const MIN_LABEL_CHARS = 4;
const MAX_LABEL_CHARS = 14;
const TICK_GAP = 12;
const TICK_TEXT_OFFSET = 8;
// The chart's box in a 1440px window, which is what the server draws.
const SERVER_BOX = { width: 1077, height: 260 };
const SVG_ACCESSIBILITY = { role: "application", tabIndex: 0 };

export interface EndAnnotation {
    amount: string;
    name: string;
    value: number;
}

interface PacePlotProps {
    animated: boolean;
    callouts: readonly AnnotationCallout[];
    compare: boolean;
    current: EndAnnotation | null;
    /** `before` is the previous tick shown, so a tick names its month when the month turns. */
    formatTick: (value: string, before: string | undefined) => string;
    lastDay: string;
    lastValue: number;
    points: PacePoint[];
    previous: EndAnnotation | null;
    /** What the card says about a day. */
    read: (point: PacePoint) => PaceReading;
    ticks: string[];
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
        <g data-end={tone} data-top={top}>
            <text className="dash-figure text-app-caption" fill={fill} textAnchor="start" x={x} y={nameY}>
                {name}
            </text>
            <text className="dash-figure text-app-caption" fill={fill} textAnchor="start" x={x} y={amountY}>
                {amount}
            </text>
        </g>
    );
}

/** Where the month totals sit at the end of the line, pushed apart when the two lines finish close together. */
function endLabelTops({ plot, yOf }: PaceGeometry, current: EndAnnotation | null, previous: EndAnnotation | null) {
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
    return { current: currentTop, previous: previousTop };
}

function PaceAnnotations({
    animated,
    callouts,
    current,
    curve,
    geometry,
    lastDay,
    previous,
    single,
    tops,
}: {
    animated: boolean;
    callouts: readonly AnnotationCallout[];
    current: EndAnnotation | null;
    curve: PaceCurve;
    geometry: PaceGeometry;
    lastDay: string;
    previous: EndAnnotation | null;
    single: boolean;
    tops: ReturnType<typeof endLabelTops>;
}) {
    const { width, xOf, yOf } = geometry;
    const endX = xOf(lastDay);
    const available = endX === undefined ? 0 : width - endX - END_LABEL_GAP - END_LABEL_INSET;
    const totals = [tops.current, tops.previous].flatMap((top) =>
        top === undefined ? [] : [{ bottom: top + END_LABEL_HEIGHT, top }]
    );
    const labelChars = Math.max(MIN_LABEL_CHARS, Math.min(MAX_LABEL_CHARS, Math.floor(available / MONO_CHAR_WIDTH)));
    const prior = usePresence(
        previous && endX !== undefined && tops.previous !== undefined
            ? [
                  {
                      amount: previous.amount,
                      // One day has no line, so last period is a dot.
                      dot: single ? { x: endX, y: yOf(previous.value) } : undefined,
                      id: "previous",
                      name: truncate(previous.name, labelChars),
                      top: tops.previous,
                      x: endX + END_LABEL_GAP,
                  },
              ]
            : [],
        animated,
        width
    );

    return (
        <g className="pointer-events-none">
            {prior.shown.map(({ enters, item: { amount, dot, id, name, top, x }, leaving }) => (
                <Fade animated={animated} enters={enters} key={id} leaving={leaving} onGone={() => prior.drop(id)}>
                    {dot ? <circle cx={dot.x} cy={dot.y} fill="var(--color-app-ghost)" r={3} /> : null}
                    <EndLabel amount={amount} name={name} tone="previous" top={top} x={x} />
                </Fade>
            ))}
            {endX !== undefined && current && tops.current !== undefined ? (
                <EndLabel
                    amount={current.amount}
                    name={truncate(current.name, labelChars)}
                    tone="current"
                    top={tops.current}
                    x={endX + END_LABEL_GAP}
                />
            ) : null}
            <PaceCallouts
                animated={animated}
                curve={curve}
                placed={placeCallouts(callouts, geometry, endX, totals, single)}
                single={single}
                width={width}
            />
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

export function PacePlot({
    animated,
    callouts,
    compare,
    current,
    formatTick,
    lastDay,
    lastValue,
    points,
    previous,
    read,
    ticks,
}: PacePlotProps) {
    const [ref, box] = useBox<HTMLDivElement>(SERVER_BOX);
    const gradient = useId();
    const { height, width } = box;
    const days = points.map((point) => point.day);
    const maxValue = Math.max(...points.map((point) => Math.max(point.spent, point.previous)), 1);
    const geometry = paceGeometry(days, width, height, maxValue * HEADROOM);
    const { plot, xOf, yOf } = geometry;
    const spentPoints = linePointsOf(points, geometry, "spent");
    const previousPoints = compare ? linePointsOf(points, geometry, "previous") : [];
    const spent = monotoneCurve(spentPoints);
    const lastX = xOf(lastDay);
    const lastY = yOf(lastValue);
    const bottom = plot.y + plot.height;
    const tops = endLabelTops(geometry, current, previous);
    const { drawLens, handlers, parts } = usePaceLens({
        animated,
        curve: spent,
        geometry,
        points,
        read,
        right: lastX ?? plot.x + plot.width,
    });
    const morph = usePaceMorph({
        animated,
        drawLens,
        geometry,
        lines: { ends: tops, previous: previousPoints, spent: spentPoints },
    });
    // The server's box is stretched to fit until the browser measures it, and on a phone that crushes the text.
    const unmeasured = box === SERVER_BOX ? "max-lg:hidden" : undefined;
    return (
        <div
            className="rounded-app-sm has-[svg:focus-visible]:outline-app-tint relative isolate h-full w-full has-[svg:focus-visible]:outline-2 has-[svg:focus-visible]:outline-offset-2 [&_svg]:outline-hidden"
            data-slot="chart"
            ref={ref}
        >
            <svg
                {...SVG_ACCESSIBILITY}
                {...handlers}
                className="block size-full touch-pan-y touch-pinch-zoom"
                preserveAspectRatio="none"
                style={{ color: "var(--color-app-trace)" }}
                viewBox={`0 0 ${width} ${height}`}
            >
                <defs>
                    <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                        <stop stopColor="currentColor" stopOpacity={0.18} />
                        <stop offset="1" stopColor="currentColor" stopOpacity={0.01} />
                    </linearGradient>
                </defs>
                {points.length > 1 ? (
                    <path d={areaPath(spent.path, plot)} fill={`url(#${gradient})`} ref={morph.area} />
                ) : null}
                {lastX === undefined ? null : (
                    <line
                        stroke="var(--color-app-ghost)"
                        strokeDasharray="3 4"
                        x1={lastX}
                        x2={lastX}
                        y1={bottom}
                        y2={plot.y}
                    />
                )}
                {/* Always here, so the morph can lower it to the floor when there is nothing left to compare. */}
                <path
                    d={monotoneCurve(previousPoints).path}
                    fill="none"
                    ref={morph.previous}
                    stroke="var(--color-app-ghost)"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                />
                <path d={spent.path} fill="none" ref={morph.spent} stroke="currentColor" strokeWidth={2} />
                <line stroke="var(--color-app-rule)" x1={plot.x} x2={plot.x + plot.width} y1={bottom} y2={bottom} />
                <g className={unmeasured}>
                    <PaceXAxisTicks format={formatTick} geometry={geometry} ticks={ticks} />
                </g>
            </svg>
            {lastX === undefined || lastY === undefined ? null : (
                // Out of the lens's picture, which would magnify it next to the marker. The glass covers it instead.
                <svg
                    aria-hidden
                    className="pointer-events-none absolute inset-0 size-full"
                    data-glass-skip=""
                    preserveAspectRatio="none"
                    viewBox={`0 0 ${width} ${height}`}
                >
                    <circle
                        cx={lastX}
                        cy={lastY}
                        fill="var(--color-app-trace)"
                        r={4}
                        ref={morph.end}
                        stroke="var(--color-app-bg)"
                        strokeWidth={2}
                    />
                </svg>
            )}
            <PaceLens {...parts} compare={compare} />
            {/* Above the lens, so the month totals and callouts stay readable. */}
            <svg
                aria-hidden
                className={cn("pointer-events-none absolute inset-0 size-full", unmeasured)}
                data-glass-skip=""
                preserveAspectRatio="none"
                ref={morph.labels}
                viewBox={`0 0 ${width} ${height}`}
            >
                <PaceAnnotations
                    animated={animated}
                    callouts={callouts}
                    current={current}
                    curve={spent}
                    geometry={geometry}
                    lastDay={lastDay}
                    previous={previous}
                    single={points.length === 1}
                    tops={tops}
                />
            </svg>
        </div>
    );
}
