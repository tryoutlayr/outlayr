import { useLatest, useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef } from "react";
import type { ComponentProps, RefObject } from "react";
import type { CurveProps } from "recharts";

import { useChartMotion } from "@/lib/chart-motion";
import { createSpring } from "@/lib/spring";
import type { SpringPreset } from "@/lib/spring";

import { outlineOf, travelBetween } from "./chart-outline";

export function useChartAnimated() {
    return useChartMotion().animationDuration !== 0;
}

/** A resize lands at once, so only new data travels. */
function plotWidth(element: SVGElement | null) {
    const svg = element?.ownerSVGElement;
    return svg ? svg.viewBox.baseVal.width || svg.width.baseVal.value : 0;
}

/** Its own function because the React Compiler skips any component with this loop in it. */
export function placeDots(dots: ArrayLike<Element>, points: ReturnType<typeof outlineOf>["points"]) {
    for (const [index, { x, y }] of points.entries()) {
        dots[index]?.setAttribute("cx", String(x));
        dots[index]?.setAttribute("cy", String(y));
    }
}

interface SpringOptions {
    /** What the numbers are measured against. They jump when it changes. */
    plotOf?: () => number | string;
    preset?: SpringPreset;
}

export function useChartSpring<K extends string>(
    targetOf: () => Record<K, number>,
    write: (frame: Readonly<Record<K, number>>) => void,
    { plotOf, preset = "settle", startOf }: SpringOptions & { startOf?: () => Record<K, number> | null } = {}
) {
    const animated = useChartAnimated();
    const draw = useLatest(write);
    const live = useRef<{
        frame: Readonly<Record<K, number>>;
        plot: number | string | undefined;
        spring: ReturnType<typeof createSpring<K>>;
    } | null>(null);
    useLayoutMirror([targetOf, animated], () => {
        const target = targetOf();
        const plot = plotOf?.();
        const start = startOf?.();
        const { current } = live;
        if (!current) {
            const spring = createSpring(target, preset, (frame) => {
                if (live.current) {
                    live.current.frame = frame;
                }
                draw.current(frame);
            });
            live.current = { frame: target, plot, spring };
            draw.current(target);
            return;
        }
        if (animated && current.plot === plot) {
            if (start) {
                current.spring.jump(start);
            }
            // React has just committed the destination. Put the live geometry back before the browser paints it.
            draw.current(current.frame);
            current.spring.to(target);
        } else {
            current.spring.jump(target);
        }
        current.plot = plot;
    });
    useOnUnmount(() => live.current?.spring.stop());
}

type Dimension = "bottom" | "height" | "left" | "top" | "width";

/** Runs one CSS length on the shared spring. Render the same value in the element's style for the server. */
export function useChartSize<T extends HTMLElement>(
    value: number,
    dimension: Dimension = "width",
    unit = "%",
    options?: SpringOptions
) {
    const ref = useRef<T>(null);
    useChartSpring(
        () => ({ value }),
        (frame) => {
            if (ref.current) {
                ref.current.style[dimension] = `${frame.value}${unit}`;
            }
        },
        options
    );
    return ref;
}

export function ChartSpan({
    basis,
    dimension = "width",
    style,
    unit = "%",
    value,
    ...props
}: ComponentProps<"span"> & {
    /** What the value is measured against. It jumps when this changes. */
    basis?: string;
    dimension?: Dimension;
    unit?: "%" | "px";
    value: number;
}) {
    const ref = useChartSize<HTMLSpanElement>(value, dimension, unit, { plotOf: () => basis ?? "" });
    return <span {...props} ref={ref} style={{ ...style, [dimension]: `${value}${unit}` }} />;
}

function useChartAttributes<K extends string>(ref: RefObject<SVGElement | null>, target: Record<K, number>) {
    useChartSpring(
        () => target,
        (frame) => {
            for (const key in frame) {
                if (Object.hasOwn(frame, key)) {
                    ref.current?.setAttribute(key, String(frame[key]));
                }
            }
        },
        { plotOf: () => plotWidth(ref.current) }
    );
}

type Numeric<K extends string> = Record<K, number>;

export function ChartRect({
    height,
    width,
    x,
    y,
    ...props
}: ComponentProps<"rect"> & Numeric<"height" | "width" | "x" | "y">) {
    const ref = useRef<SVGRectElement>(null);
    useChartAttributes(ref, { height, width, x, y });
    return <rect {...props} height={height} ref={ref} width={width} x={x} y={y} />;
}

export function ChartDot({ cx, cy, ...props }: ComponentProps<"circle"> & Numeric<"cx" | "cy">) {
    const ref = useRef<SVGCircleElement>(null);
    useChartAttributes(ref, { cx, cy });
    return <circle {...props} cx={cx} cy={cy} ref={ref} />;
}

/** A gridline or a label that keeps its value while the axis under it changes. */
export function ChartGroup({ x, y, ...props }: ComponentProps<"g"> & Numeric<"x" | "y">) {
    const ref = useRef<SVGGElement>(null);
    useChartSpring(
        () => ({ x, y }),
        (frame) => ref.current?.setAttribute("transform", `translate(${frame.x} ${frame.y})`),
        { plotOf: () => plotWidth(ref.current) }
    );
    return <g {...props} ref={ref} transform={`translate(${x} ${y})`} />;
}

/** A line's trip. It can outlive the element that draws it. */
export interface PathTrip {
    commands: string;
    drawn: string;
    moving: boolean;
    path: SVGPathElement;
    plot: number;
    show: (d: string, moving: boolean) => void;
    spring: ReturnType<typeof createSpring<string>> | null;
    target: string;
}

interface PathMotionOptions {
    declared?: string | undefined;
    onDraw?: ((d: string, moving: boolean) => void) | undefined;
    points?: CurveProps["points"];
}

/**
 * Moves a path from the shape on screen to the one just committed: `declared`, or what Recharts wrote for `points`.
 * The caller keeps the trip, because Recharts replaces the path element whenever its data changes. `onDraw` runs after
 * every write, for marks that read the live line.
 */
export function usePathMotion(
    ref: RefObject<SVGPathElement | null>,
    tripRef: RefObject<PathTrip | null>,
    { declared, onDraw, points }: PathMotionOptions
) {
    const animated = useChartAnimated();
    const notify = useLatest(onDraw);
    useLayoutMirror([ref, declared, points, animated], () => {
        const path = ref.current;
        const d = declared ?? path?.getAttribute("d");
        if (!path || !d) {
            tripRef.current?.spring?.stop();
            tripRef.current = null;
            return;
        }
        const show = (next: string, moving: boolean) => {
            if (!path.isConnected) {
                return;
            }
            path.setAttribute("d", next);
            if (tripRef.current) {
                tripRef.current.drawn = next;
                tripRef.current.moving = moving;
            }
            notify.current?.(next, moving);
        };
        const last = tripRef.current;
        // Recharts can render the same element again, and it then still holds a frame of the trip in progress.
        const target = declared === undefined && path === last?.path && d === last.drawn ? last.target : d;
        const plot = plotWidth(path);
        const next = outlineOf(target);
        const commands = next.gaps.join("#");
        if (!last || !animated || plot !== last.plot) {
            last?.spring?.stop();
            tripRef.current = { commands, drawn: target, moving: false, path, plot, show, spring: null, target };
            show(target, false);
            return;
        }
        last.path = path;
        last.show = show;
        if (target === last.target) {
            show(last.drawn, last.moving);
            return;
        }
        last.target = target;
        if (!last.spring || commands !== last.commands) {
            const start = travelBetween(outlineOf(last.drawn), next);
            last.spring?.stop();
            last.commands = commands;
            last.spring = null;
            if (!start) {
                show(target, false);
                path.animate([{ opacity: 0 }, { opacity: 1 }], 180);
                return;
            }
            const lineOf = (frame: Readonly<Record<string, number>>) =>
                next.gaps.map((gap, index) => gap + (frame[index] ?? "")).join("");
            last.spring = createSpring<string>(start, "settle", (frame, speed) => {
                last.show(lineOf(frame), speed > 0);
            });
            show(lineOf(start), true);
        } else {
            show(last.drawn, true);
        }
        last.spring.to(Object.fromEntries(next.values.entries()));
    });
    // Layout effects run first, so by now a replacement has taken the trip over.
    useOnUnmount(() => {
        if (tripRef.current?.path.isConnected === false) {
            tripRef.current.spring?.stop();
            tripRef.current = null;
        }
    });
}

export function ChartPath({
    onDraw,
    ...props
}: ComponentProps<"path"> & { onDraw?: (d: string, moving: boolean) => void }) {
    const ref = useRef<SVGPathElement>(null);
    const tripRef = useRef<PathTrip | null>(null);
    usePathMotion(ref, tripRef, { declared: props.d, onDraw });
    return <path {...props} ref={ref} />;
}

type Box = Numeric<"height" | "left" | "top" | "width">;

/**
 * One highlight for a whole plot. It travels to the element marked `data-chart-active` inside the same positioned
 * parent, so that element must sit at its destination and never be on a spring itself. Pass `layout` when new data
 * can move the element without changing which one is active.
 */
export function ChartHighlight({
    active,
    className,
    layout,
}: {
    active: number | string | null;
    className: string;
    layout?: object;
}) {
    const animated = useChartAnimated();
    const ref = useRef<HTMLSpanElement>(null);
    const spring = useRef<ReturnType<typeof createSpring<keyof Box>> | null>(null);
    const width = useRef(0);
    const move = useLatest(() => {
        const element = ref.current;
        const plot = element?.parentElement;
        const target = plot?.querySelector("[data-chart-active]")?.getBoundingClientRect();
        if (!element || !plot || !target?.width) {
            spring.current?.stop();
            spring.current = null;
            if (element) {
                element.hidden = true;
            }
            return;
        }
        element.hidden = false;
        const origin = plot.getBoundingClientRect();
        // Shares of the plot, so a resize carries the highlight along between two measures.
        const box: Box = {
            height: (target.height / plot.clientHeight) * 100,
            left: ((target.left - origin.left - plot.clientLeft) / plot.clientWidth) * 100,
            top: ((target.top - origin.top - plot.clientTop) / plot.clientHeight) * 100,
            width: (target.width / plot.clientWidth) * 100,
        };
        const resized = width.current !== plot.clientWidth;
        width.current = plot.clientWidth;
        if (spring.current && animated && !resized) {
            spring.current.to(box);
            return;
        }
        spring.current ??= createSpring(box, "settle", (frame) => {
            element.style.height = `${frame.height}%`;
            element.style.left = `${frame.left}%`;
            element.style.top = `${frame.top}%`;
            element.style.width = `${frame.width}%`;
        });
        spring.current.jump(box);
    });
    useLayoutMirror([active, animated, layout], () => {
        move.current();
    });
    useLayoutMirror([move], () => {
        const plot = ref.current?.parentElement;
        if (!plot) {
            return;
        }
        const observer = new ResizeObserver(() => move.current());
        observer.observe(plot);
        return () => {
            observer.disconnect();
            spring.current?.stop();
        };
    });
    return <span aria-hidden className={`pointer-events-none absolute ${className}`} hidden ref={ref} />;
}
