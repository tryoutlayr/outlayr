import {
    Line,
    LineChart,
    ReferenceDot,
    ReferenceLine,
    Text,
    XAxis,
    YAxis,
    useChartWidth,
    usePlotArea,
    useXAxisScale,
    useYAxisScale,
} from "recharts";
import type { TooltipPayloadEntry, XAxisTickContentProps } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";

import type { PacePoint } from "./pace";

const MARGIN = { bottom: 28, left: 2, right: 104, top: 30 };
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

interface PacePlotProps {
    callouts: readonly AnnotationCallout[];
    compare: boolean;
    config: ChartConfig;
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

function PaceTick({
    index,
    payload,
    textAnchor,
    tickFormatter,
    verticalAnchor,
    visibleTicksCount,
    x,
    y,
}: XAxisTickContentProps) {
    const value = String(payload.value);
    const label = tickFormatter?.(value, index) ?? value;
    let anchor = textAnchor;
    if (index === 0) {
        anchor = "start";
    } else if (index === visibleTicksCount - 1) {
        anchor = "end";
    }
    return (
        <Text
            className="text-app-caption"
            fill="var(--color-app-muted)"
            style={{ fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}
            textAnchor={anchor}
            verticalAnchor={verticalAnchor}
            x={x}
            y={y}
        >
            {label}
        </Text>
    );
}

const labelWidth = (label: string) => label.length * MONO_CHAR_WIDTH;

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

function PaceXAxis({
    days,
    format,
    ticks,
}: {
    days: readonly string[];
    format: PacePlotProps["formatTick"];
    ticks: readonly string[];
}) {
    // The axis scale depends on its ticks, so reading it here loops; the chart width does not.
    const width = useChartWidth();
    const plotWidth = width ? width - MARGIN.left - MARGIN.right : 0;
    // A LineChart's category axis is a point scale: the first and last days sit on the plot edges.
    const xOf = (day: string) => {
        const index = days.indexOf(day);
        if (plotWidth <= 0 || index === -1) {
            return undefined;
        }
        return MARGIN.left + (days.length > 1 ? (index / (days.length - 1)) * plotWidth : plotWidth / 2);
    };
    const labels = fitTicks(ticks, xOf, format);
    return (
        <XAxis
            axisLine={{ stroke: "var(--color-app-rule)", strokeWidth: 1 }}
            dataKey="day"
            interval={0}
            tick={PaceTick}
            tickFormatter={(value: string) => labels.get(value) ?? value}
            tickLine={false}
            ticks={[...labels.keys()]}
        />
    );
}

function truncate(text: string, max: number) {
    if (text.length <= max) {
        return text;
    }
    return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function pointOf(item: TooltipPayloadEntry): PacePoint | undefined {
    // SAFETY: Recharts puts each Line's data row object in payload.
    return item.payload as PacePoint | undefined;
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
    lastDay,
    previous,
}: {
    callouts: readonly AnnotationCallout[];
    current: EndAnnotation | null;
    lastDay: string;
    previous: EndAnnotation | null;
}) {
    const width = useChartWidth();
    const plotArea = usePlotArea();
    const xScale = useXAxisScale();
    const yScale = useYAxisScale();
    if (!width || !plotArea || !xScale || !yScale) {
        return null;
    }

    const xOf = (day: string) => xScale(day, { position: "middle" });
    const yOf = (value: number) => yScale(value);
    const endX = xOf(lastDay);
    const available = endX === undefined ? 0 : width - endX - END_LABEL_GAP - END_LABEL_INSET;
    const labelChars = Math.max(MIN_LABEL_CHARS, Math.min(MAX_LABEL_CHARS, Math.floor(available / MONO_CHAR_WIDTH)));
    const previousY = previous ? yOf(previous.value) : undefined;
    const currentY = current ? yOf(current.value) : undefined;
    const currentHigher = previous !== null && current !== null && current.value > previous.value;
    const aboveY = currentHigher ? currentY : previousY;
    const belowY = currentHigher ? previousY : currentY;
    const plotTop = plotArea.y;
    const plotBottom = plotArea.y + plotArea.height;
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
    const maxValue = Math.max(...points.map((point) => Math.max(point.spent, point.previous)), 1);
    const ceiling = maxValue * HEADROOM;

    return (
        <ChartContainer className="h-full w-full" config={config}>
            <LineChart data={points} margin={MARGIN}>
                <PaceXAxis days={points.map((point) => point.day)} format={formatTick} ticks={ticks} />
                <YAxis domain={[0, ceiling]} hide />
                <ChartTooltip
                    content={
                        <ChartTooltipContent
                            className="min-w-36"
                            hideLabel
                            itemCaption={(item) => {
                                const point = pointOf(item);
                                if (!point) {
                                    return undefined;
                                }
                                return formatDay(item.dataKey === "previous" ? point.priorDay : point.day);
                            }}
                            valueFormatter={(value) => formatAmount(Number(value))}
                        />
                    }
                    cursor={{ stroke: "var(--color-app-rule)", strokeDasharray: "3 3", strokeWidth: 1 }}
                />
                <ReferenceLine stroke="var(--color-app-ghost)" strokeDasharray="3 4" strokeWidth={1} x={lastDay} />
                {compare ? (
                    <Line
                        activeDot={false}
                        dataKey="previous"
                        dot={false}
                        isAnimationActive={false}
                        name="previous"
                        stroke="var(--color-app-ghost)"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        type="monotone"
                    />
                ) : null}
                <Line
                    activeDot={{
                        fill: "var(--color-app-trace)",
                        r: 3,
                        stroke: "var(--color-app-bg)",
                        strokeWidth: 2,
                    }}
                    dataKey="spent"
                    dot={false}
                    isAnimationActive={false}
                    name="spent"
                    stroke="var(--color-app-trace)"
                    strokeWidth={2}
                    type="monotone"
                />
                <ReferenceDot
                    fill="var(--color-app-trace)"
                    r={4}
                    stroke="var(--color-app-bg)"
                    strokeWidth={2}
                    x={lastDay}
                    y={lastValue}
                />
                <PaceAnnotations callouts={callouts} current={current} lastDay={lastDay} previous={previous} />
            </LineChart>
        </ChartContainer>
    );
}
