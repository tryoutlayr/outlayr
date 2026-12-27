import { useLatest, useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { repaintGlass } from "@/lib/glass/load";

import { useChartAnimated, useChartSpring } from "./chart-motion";
import { GlassLens } from "./glass";

export interface Plot {
    height: number;
    width: number;
    x: number;
    y: number;
}

interface Point {
    x: number;
    y: number;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, Math.max(0, max)));

/** The height of a drawn line at `x`. A curve's length does not grow evenly with x, so this searches for it. */
export function heightAt(path: SVGPathElement, x: number) {
    let low = 0;
    let high = path.getTotalLength();
    for (let step = 0; step < 16; step += 1) {
        const middle = (low + high) / 2;
        if (path.getPointAtLength(middle).x < x) {
            low = middle;
        } else {
            high = middle;
        }
    }
    return path.getPointAtLength(high).y;
}

interface ChartProbeProps {
    children?: ReactNode;
    color: string;
    /** Draws the magnifying lens. The value names the drawn line, so new data refreshes what the lens shows. */
    lens?: string;
    plot: Plot;
    /** The point of the live line at `x`. */
    pointAt: (x: number) => Point;
    /** Set to a function that puts the marks back on the line. Call it when the line moves under them. */
    redrawRef?: RefObject<((line: string, moving: boolean) => void) | null>;
    width: number;
    x: number;
}

/** The guide, marker, lens and tooltip of a line chart, all placed from one spring on the horizontal position. */
export function ChartProbe({ children, color, lens, plot, pointAt, redrawRef, width, x }: ChartProbeProps) {
    const animated = useChartAnimated();
    const guide = useRef<HTMLSpanElement>(null);
    const glass = useRef<HTMLSpanElement>(null);
    const marker = useRef<HTMLSpanElement>(null);
    const tip = useRef<HTMLDivElement>(null);
    const position = useRef({ across: 0, down: 0, x });
    const size = lens === undefined ? 0 : 2 * (width < 560 ? 34 : 43);
    const gap = size / 2 + 12;
    const draw = useLatest(() => {
        const frame = position.current;
        const point = pointAt(frame.x);
        if (guide.current) {
            guide.current.style.translate = `${point.x}px ${plot.y}px`;
        }
        if (marker.current) {
            marker.current.style.translate = `${point.x}px ${point.y}px`;
        }
        if (glass.current) {
            glass.current.style.translate = `${point.x - size / 2}px ${point.y - size / 2}px`;
            repaintGlass(glass.current);
        }
        if (tip.current) {
            const { offsetHeight, offsetWidth } = tip.current;
            const left = point.x - offsetWidth / 2 + (frame.across / 100) * (offsetWidth / 2 + gap);
            const top = point.y - offsetHeight / 2 + (frame.down / 100) * (offsetHeight / 2 + gap);
            tip.current.style.translate = `${clamp(left, width - offsetWidth)}px ${
                plot.y + clamp(top - plot.y, plot.height - offsetHeight)
            }px`;
        }
    });
    useChartSpring(
        () => {
            const tipWidth = tip.current?.offsetWidth ?? 0;
            const tipHeight = tip.current?.offsetHeight ?? 0;
            // Right of the marker, else left, else above, else below. 100 is one full step out from its centre.
            if (x + gap + tipWidth <= width) {
                return { across: 100, down: 0, x };
            }
            if (x - gap >= tipWidth) {
                return { across: -100, down: 0, x };
            }
            return { across: 0, down: pointAt(x).y - gap - tipHeight >= plot.y ? -100 : 100, x };
        },
        (frame) => {
            position.current = frame;
            draw.current();
        },
        { plotOf: () => width, preset: "track" }
    );
    useLayoutMirror([redrawRef], () => {
        if (!redrawRef) {
            return;
        }
        redrawRef.current = (line, moving) => {
            // The lens reads a cached picture of the plot. Take a new one once the line has landed.
            if (!moving && glass.current) {
                glass.current.dataset.glassRevision = line;
            }
            draw.current();
        };
        return () => {
            redrawRef.current = null;
        };
    });
    return (
        <>
            <span
                aria-hidden
                className="border-app-rule pointer-events-none absolute top-0 left-0 border-l border-dashed"
                data-glass-skip=""
                ref={guide}
                style={{ height: plot.height }}
            />
            {lens === undefined ? null : (
                <GlassLens
                    animated={animated}
                    height={size}
                    key={size}
                    ref={glass}
                    revision={lens}
                    width={size}
                    x={0}
                    y={0}
                />
            )}
            <span
                aria-hidden
                className="border-app-bg pointer-events-none absolute -top-1.25 -left-1.25 size-2.5 rounded-full border-2"
                data-glass-skip=""
                ref={marker}
                style={{ background: color }}
            />
            {children ? (
                <div
                    className="pointer-events-none absolute top-0 left-0 w-max max-w-full"
                    data-glass-skip=""
                    ref={tip}
                >
                    {children}
                </div>
            ) : null}
        </>
    );
}
