"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import * as RechartsPrimitive from "recharts";
import type { TooltipPayloadEntry, TooltipValueType } from "recharts";

import { cn } from "@/lib/utils";

import { ChartDot, placeDots, usePathMotion } from "./chart-motion";
import type { PathTrip } from "./chart-motion";
import { heightAt, outlineOf, stretchesOf } from "./chart-outline";
import { ChartProbe } from "./chart-probe";

const INITIAL_DIMENSION = { height: 200, width: 320 } as const;

export type ChartConfig = Record<
    string,
    {
        label?: React.ReactNode;
        color?: string;
    }
>;

const ChartContext = React.createContext<ChartConfig | null>(null);

type Redraw = React.ComponentProps<typeof ChartProbe>["redrawRef"];
const HostContext = React.createContext<HTMLDivElement | null>(null);
const RedrawContext = React.createContext<Redraw>(undefined);
type Order = 0 | 1 | 2;
type Trip = React.RefObject<PathTrip | null>;
/** One for each `order` a chart can use. */
const newTrips = (): readonly [Trip, Trip, Trip] => [{ current: null }, { current: null }, { current: null }];
const TripsContext = React.createContext(newTrips());

function useChart() {
    const config = React.useContext(ChartContext);
    if (config === null) {
        throw new Error("useChart must be used within a <ChartContainer />");
    }
    return config;
}

function ChartStyle({ id, config }: { id: string; config: ChartConfig }) {
    const variables = Object.entries(config)
        .filter(([, item]) => item.color !== undefined)
        .map(([key, item]) => `  --color-${key}: ${item.color};`);
    if (variables.length === 0) {
        return null;
    }
    const css = `[data-chart="${id}"] {\n${variables.join("\n")}\n}`;
    return <style>{css}</style>;
}

function ChartContainer({
    id,
    className,
    children,
    config,
    initialDimension = INITIAL_DIMENSION,
    ...props
}: React.ComponentProps<"div"> & {
    config: ChartConfig;
    children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
    initialDimension?: {
        width: number;
        height: number;
    };
}) {
    const [host, setHost] = React.useState<HTMLDivElement | null>(null);
    const redraw: NonNullable<Redraw> = React.useRef(null);
    const [trips] = React.useState(newTrips);
    const uniqueId = React.useId();
    const chartId = `chart-${id ?? uniqueId.replaceAll(":", "")}`;

    return (
        <ChartContext.Provider value={config}>
            <div
                ref={setHost}
                data-slot="chart"
                data-chart={chartId}
                className={cn(
                    "rounded-app-sm has-[.recharts-surface:focus-visible]:outline-app-tint relative isolate flex justify-center has-[.recharts-surface:focus-visible]:outline-2 has-[.recharts-surface:focus-visible]:outline-offset-2 [&_.recharts-layer]:outline-hidden [&_.recharts-surface]:outline-hidden",
                    // Recharts wraps the plot in a box of no size, and the lens leaves empty boxes out.
                    "[&_.recharts-responsive-container>div]:size-full!",
                    className
                )}
                {...props}
            >
                <ChartStyle config={config} id={chartId} />
                <HostContext.Provider value={host}>
                    <RedrawContext.Provider value={redraw}>
                        <TripsContext.Provider value={trips}>
                            <RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>
                                {children}
                            </RechartsPrimitive.ResponsiveContainer>
                        </TripsContext.Provider>
                    </RedrawContext.Provider>
                </HostContext.Provider>
            </div>
        </ChartContext.Provider>
    );
}

function ChartCurve({ order, points, ...props }: RechartsPrimitive.CurveProps & { order: Order }) {
    const ref = React.useRef<SVGPathElement>(null);
    const redraw = React.useContext(RedrawContext);
    const trips = React.useContext(TripsContext);
    const onDraw = (line: string, moving: boolean) => {
        // Recharts draws the points in a layer of their own, away from their line.
        const dots = ref.current?.ownerSVGElement?.querySelectorAll(`[data-chart-point="${order}"]`);
        if (dots?.length) {
            placeDots(dots, outlineOf(line).points);
        }
        redraw?.current?.(line, moving);
    };
    usePathMotion(ref, trips[order], { onDraw, points });
    return (
        <RechartsPrimitive.Curve
            className="recharts-line-curve"
            clipPath={props.clipPath}
            data-chart-line={order}
            fill="none"
            pathRef={ref}
            points={points}
            stroke={props.stroke}
            strokeDasharray={props.strokeDasharray}
            strokeWidth={props.strokeWidth}
            type={props.type}
        />
    );
}

// oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- Recharts names its custom renderer.
const drawnBy = (mark: React.JSX.Element) => ({ shape: mark });

/** Spread onto a Recharts Line. The marker rides the lowest `order` that reaches its position. */
export const chartLine = (order: Order = 0) => ({
    activeDot: false,
    isAnimationActive: false,
    ...drawnBy(<ChartCurve order={order} />),
});

interface PointProps {
    cx?: number;
    cy?: number;
    fill?: string;
}

/** For a straight Line's `dot`. The line places these while it travels. */
export function ChartPoint({ cx, cy, fill, order = 0 }: PointProps & { order?: Order }) {
    return cx === undefined || cy === undefined ? null : (
        <circle
            cx={cx}
            cy={cy}
            data-chart-point={order}
            fill={fill}
            r={2.5}
            stroke="var(--color-app-bg)"
            strokeWidth={1}
        />
    );
}

function Today({ cx, cy, fill }: PointProps) {
    return cx === undefined || cy === undefined ? null : (
        <ChartDot cx={cx} cy={cy} data-chart-point="" fill={fill} r={4} stroke="var(--color-app-bg)" strokeWidth={2} />
    );
}

/** Spread onto a ReferenceDot for the day the ledger is on. */
export const chartToday = (color: string) => ({ ...drawnBy(<Today />), fill: color });

const drawnLines = new WeakMap<SVGPathElement, { d: string; stretches: ReturnType<typeof stretchesOf> }>();

/** A long line costs milliseconds to parse, and it only changes while it travels. */
function readStretches(line: SVGPathElement) {
    const d = line.getAttribute("d") ?? "";
    const known = drawnLines.get(line);
    if (known?.d === d) {
        return known.stretches;
    }
    const stretches = stretchesOf(d);
    drawnLines.set(line, { d, stretches });
    return stretches;
}

/**
 * Recharts still decides which data point is active. This only draws the marks for it. Keep it mounted between two
 * readings, or the marks have no way to leave.
 */
export function ChartCursor({
    active: reading,
    children,
    color,
    lens,
}: {
    active: boolean;
    children?: React.ReactNode;
    color: string;
    lens?: boolean;
}) {
    const host = React.useContext(HostContext);
    const redraw = React.useContext(RedrawContext);
    const plot = RechartsPrimitive.usePlotArea();
    const active = RechartsPrimitive.useActiveTooltipCoordinate();
    const label = RechartsPrimitive.useActiveTooltipLabel();
    const scale = RechartsPrimitive.useXAxisScale();
    const width = RechartsPrimitive.useChartWidth();
    if (!host || !plot || !width) {
        return null;
    }
    const pointAt = (x: number) => {
        const lines = [...host.querySelectorAll<SVGPathElement>("[data-chart-line]")].toSorted(
            (a, b) => Number(a.dataset.chartLine) - Number(b.dataset.chartLine)
        );
        for (const line of lines) {
            const y = heightAt(readStretches(line), x);
            if (y !== null) {
                return { x, y };
            }
        }
        // A single day has a point and no line.
        return {
            x,
            y: host.querySelector<SVGCircleElement>("[data-chart-point]")?.cy.baseVal.value ?? active?.y ?? plot.y,
        };
    };
    return createPortal(
        <ChartProbe
            active={reading && active !== undefined}
            color={color}
            lens={lens}
            plot={plot}
            pointAt={pointAt}
            redrawRef={redraw}
            width={width}
            // A resize moves the point, and Recharts keeps the old coordinate until the pointer moves again.
            x={scale?.(label) ?? active?.x ?? plot.x}
        >
            {children}
        </ChartProbe>,
        host
    );
}

interface ChartTooltipProps extends Omit<ChartTooltipContentProps, "active" | "color" | "label" | "payload"> {
    /** The marker's. Each row of the tooltip keeps the colour of its own line. */
    color: string;
    lens?: boolean;
}

function TooltipMarks({ lens, marker, ...content }: ChartTooltipContentProps & { lens?: boolean; marker: string }) {
    return (
        <ChartCursor active={content.active === true && !!content.payload?.length} color={marker} lens={lens}>
            <ChartTooltipContent {...content} />
        </ChartCursor>
    );
}

function ChartTooltip({ color, ...content }: ChartTooltipProps) {
    return (
        <RechartsPrimitive.Tooltip
            content={<TooltipMarks {...content} marker={color} />}
            cursor={false}
            isAnimationActive={false}
        />
    );
}

export interface ChartTooltipContentProps extends Omit<React.ComponentProps<"div">, "color" | "content"> {
    active?: boolean;
    color?: string;
    hideIndicator?: boolean;
    hideLabel?: boolean;
    indicator?: "dashed" | "dot" | "line";
    itemCaption?: (item: TooltipPayloadEntry) => string | undefined;
    label?: React.ReactNode;
    labelClassName?: string;
    labelFormatter?: (label: React.ReactNode, payload: readonly TooltipPayloadEntry[]) => React.ReactNode;
    nameKey?: string;
    payload?: readonly TooltipPayloadEntry[];
    valueFormatter?: (value: TooltipValueType | undefined) => React.ReactNode;
}

function ChartTooltipContent({
    active,
    payload,
    className,
    indicator = "dot",
    hideLabel = false,
    hideIndicator = false,
    itemCaption,
    label,
    labelFormatter,
    labelClassName,
    valueFormatter,
    color,
    nameKey,
}: ChartTooltipContentProps) {
    const config = useChart();
    if (active !== true || !payload?.length) {
        return null;
    }

    const labelKey = nameKey ?? (label === undefined || label === null ? "value" : String(label));
    const displayLabel = config[labelKey]?.label ?? label;
    let tooltipLabel: React.ReactNode = null;
    if (!hideLabel) {
        if (labelFormatter && displayLabel !== undefined) {
            tooltipLabel = (
                <div className={cn("dash-figure font-medium", labelClassName)}>
                    {labelFormatter(displayLabel, payload)}
                </div>
            );
        } else if (displayLabel !== undefined && displayLabel !== null && displayLabel !== "") {
            tooltipLabel = <div className={cn("dash-figure font-medium", labelClassName)}>{displayLabel}</div>;
        }
    }
    const nestLabel = payload.length === 1 && indicator !== "dot";

    return (
        <div
            className={cn(
                "border-app-strong bg-app-float text-app-ink rounded-app-lg grid min-w-32 items-start gap-1.5 border px-2.5 py-1.5 shadow-(--shadow-app-popover)",
                className
            )}
        >
            {nestLabel ? null : tooltipLabel}
            <div className="grid gap-1.5">
                {payload
                    .filter((item) => item.type !== "none")
                    .map((item, index) => {
                        const key = nameKey ?? String(item.name ?? item.dataKey ?? "value");
                        const itemConfig = config[key] ?? config[String(item.dataKey ?? "value")];
                        const indicatorColor = color ?? item.color ?? item.fill;
                        const caption = itemCaption?.(item);
                        const displayName = itemConfig?.label ?? item.name;
                        let displayValue: React.ReactNode = "";
                        if (item.value != null) {
                            displayValue =
                                valueFormatter === undefined ? String(item.value) : valueFormatter(item.value);
                        }
                        return (
                            <div
                                className={cn(
                                    "flex w-full flex-wrap items-center gap-2",
                                    indicator === "dot" ? "items-center" : "items-stretch"
                                )}
                                key={`${key}-${index}`}
                            >
                                {hideIndicator ? null : (
                                    <div
                                        className={cn("shrink-0 rounded-[2px]", {
                                            "h-2.5 w-2.5": indicator === "dot",
                                            "w-0 border-[1.5px] border-dashed bg-transparent": indicator === "dashed",
                                            "my-0.5": nestLabel && indicator === "dashed",
                                            "w-1": indicator === "line",
                                        })}
                                        style={
                                            indicator === "dashed"
                                                ? { borderColor: indicatorColor }
                                                : { backgroundColor: indicatorColor }
                                        }
                                    />
                                )}
                                <div
                                    className={cn(
                                        "flex flex-1 justify-between gap-x-4 leading-none",
                                        nestLabel ? "items-end" : "items-center"
                                    )}
                                >
                                    <div className="grid min-w-0 gap-1.5">
                                        {nestLabel ? tooltipLabel : null}
                                        <span className="text-app-muted">
                                            {caption === undefined ? (
                                                displayName
                                            ) : (
                                                <span className="flex flex-col gap-0.5">
                                                    <span>{displayName}</span>
                                                    <span className="dash-figure text-app-caption">{caption}</span>
                                                </span>
                                            )}
                                        </span>
                                    </div>
                                    <span className="text-app-ink dash-figure font-medium whitespace-nowrap">
                                        {displayValue}
                                    </span>
                                </div>
                            </div>
                        );
                    })}
            </div>
        </div>
    );
}

export { ChartContainer, ChartStyle, ChartTooltip };
