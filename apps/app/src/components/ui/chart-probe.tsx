import { useLatest, useLayoutMirror, useTimers } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

import { repaintGlass, restGlass } from "@/lib/glass/load";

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

/** How far the lens reaches from the marker. The big one needs the wide gutters a page has from 640 pixels up. */
export const lensReach = (width: number) => (width < 608 ? 34 : 43);

/** A new picture of the plot loads as an image. Until then the glass still holds the old line. */
const PICTURE_DELAY = 80;

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, Math.max(0, max)));

/** Quarter turns round the marker: right of it, else left, else above, else below. */
function sideOf(x: number, reach: number, width: number, above: boolean) {
    if (x + reach <= width) {
        return 0;
    }
    if (x >= reach) {
        return 2;
    }
    return above ? 1 : 3;
}

/** The tooltip changes side by going round the marker, never across it. `over` takes it over the top. */
function turnTo(side: number, from: number, over: boolean) {
    const steps = (((side - from) % 4) + 4) % 4;
    if (steps === 2) {
        const leavesRight = ((from % 4) + 4) % 4 === 0;
        return from + (leavesRight === over ? 2 : -2);
    }
    return from + (steps === 3 ? -1 : steps);
}

interface ChartProbeProps {
    /** Whether something is being read. The marks grow in at that point and shrink away on the last one. */
    active: boolean;
    children?: ReactNode;
    color: string;
    /** Draws the magnifying lens. Names all the chart draws besides its line, so new labels get a new picture. */
    lens?: string;
    /** False shows the marks and puts the lens away, for a point that stays pinned with nobody reading it. */
    magnify?: boolean;
    plot: Plot;
    /** The point of the live line at `x`. */
    pointAt: (x: number) => Point;
    /** Set to a function that puts the marks back on the line. Call it when the line moves under them. */
    redrawRef?: RefObject<((line: string, moving: boolean) => void) | null>;
    width: number;
    x: number;
}

/** The guide, marker, lens and tooltip of a line chart, all placed from one spring on the horizontal position. */
export function ChartProbe({
    active,
    children,
    color,
    lens,
    magnify = true,
    plot,
    pointAt,
    redrawRef,
    width,
    x,
}: ChartProbeProps) {
    const animated = useChartAnimated();
    // Nothing is read any more while the marks leave, so they keep what they last said.
    const [last, setLast] = useState({ children, color, x });
    if (active && (last.children !== children || last.color !== color || last.x !== x)) {
        setLast({ children, color, x });
    }
    const shown = active ? { children, color, x } : last;
    const guide = useRef<HTMLSpanElement>(null);
    const glass = useRef<HTMLSpanElement>(null);
    const marker = useRef<HTMLSpanElement>(null);
    const tip = useRef<HTMLDivElement>(null);
    const position = useRef({ lens: 0, reveal: 0, turn: 0, x });
    const quarter = useRef(0);
    const picture = useRef({ count: 0, line: "" });
    const pictured = useTimers();
    const size = lens === undefined ? 0 : 2 * lensReach(width);
    const reach = magnify ? size / 2 : 0;
    const gap = reach + 12;
    const draw = useLatest(() => {
        const frame = position.current;
        const point = pointAt(frame.x);
        const reveal = clamp(frame.reveal, 1);
        const open = clamp(frame.lens, 1);
        const show = (element: HTMLElement | null, opacity: number) => {
            if (element) {
                element.style.visibility = reveal ? "visible" : "hidden";
                element.style.opacity = `${opacity}`;
            }
        };
        show(guide.current, reveal);
        show(marker.current, reveal);
        if (guide.current) {
            guide.current.style.translate = `${point.x}px ${plot.y}px`;
        }
        if (marker.current) {
            marker.current.style.translate = `${point.x}px ${point.y}px`;
            marker.current.style.scale = `${reveal}`;
        }
        if (glass.current) {
            glass.current.style.translate = `${point.x - size / 2}px ${point.y - size / 2}px`;
            // Full size while hidden keeps the glass compiled and its picture of the chart ready for the next hover.
            glass.current.style.scale = open ? `${open}` : "";
            glass.current.style.visibility = open ? "visible" : "hidden";
            restGlass(glass.current, !open);
            repaintGlass(glass.current);
        }
        if (tip.current) {
            const { offsetHeight, offsetWidth } = tip.current;
            const angle = (frame.turn / 100) * (Math.PI / 2);
            // The lens pushes the tooltip out as it opens.
            const away = 12 + (open * size) / 2;
            const left = clamp(
                point.x - offsetWidth / 2 + Math.cos(angle) * (offsetWidth / 2 + away),
                width - offsetWidth
            );
            const top =
                plot.y +
                clamp(
                    point.y - offsetHeight / 2 - Math.sin(angle) * (offsetHeight / 2 + away) - plot.y,
                    plot.height - offsetHeight
                );
            tip.current.style.translate = `${left}px ${top}px`;
            // On a steep line neither way round has room for it all along. It clears there, and only on its way.
            const clear = Math.max(
                left - point.x,
                point.x - left - offsetWidth,
                top - point.y,
                point.y - top - offsetHeight
            );
            const turning = clamp(Math.abs(frame.turn - quarter.current * 100) / 25, 1);
            show(tip.current, reveal * (1 - turning * (1 - clamp(clear / 8, 1))));
        }
    });
    useChartSpring(
        () => {
            if (!active) {
                // On to the point the tooltip still names, so marks left in a hurry do not turn back.
                return { lens: 0, reveal: 0, turn: quarter.current * 100, x: shown.x };
            }
            const tipWidth = tip.current?.offsetWidth ?? 0;
            const tipHeight = tip.current?.offsetHeight ?? 0;
            const from = position.current.x;
            const heights = Array.from({ length: 13 }, (_, step) => pointAt(from + ((x - from) * step) / 12).y);
            const above = Math.min(...heights) - plot.y;
            const below = plot.y + plot.height - Math.max(...heights);
            const over = above >= Math.min(gap + tipHeight, below);
            const side = sideOf(x, gap + tipWidth, width, pointAt(x).y - gap - tipHeight >= plot.y);
            quarter.current = position.current.reveal ? turnTo(side, quarter.current, over) : side;
            return { lens: magnify ? 1 : 0, reveal: 1, turn: quarter.current * 100, x };
        },
        (frame) => {
            position.current = frame;
            draw.current();
        },
        {
            plotOf: () => width,
            preset: "track",
            // They appear where they are asked for, not on the way there from the last point.
            startOf: () =>
                active && !position.current.reveal ? { lens: 0, reveal: 0, turn: quarter.current * 100, x } : null,
        }
    );
    const takePicture = (line: string) => {
        if (glass.current) {
            // Counted, because a line can land on the shape of an earlier picture.
            picture.current = { count: picture.current.count + 1, line };
            glass.current.dataset.glassRevision = String(picture.current.count);
            repaintGlass(glass.current);
        }
    };
    useLayoutMirror([lens], () => {
        takePicture(picture.current.line);
    });
    useLayoutMirror([redrawRef], () => {
        if (!redrawRef) {
            return;
        }
        redrawRef.current = (line, moving) => {
            const node = glass.current;
            if (node) {
                pictured.clear();
                if (moving) {
                    // The glass shows a cached picture, so a line on its way shows through the bare rim instead.
                    node.dataset.morphing = "";
                } else {
                    if (picture.current.line !== line || node.dataset.morphing !== undefined) {
                        takePicture(line);
                    }
                    pictured.after(PICTURE_DELAY, () => {
                        delete node.dataset.morphing;
                    });
                }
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
                className="border-app-rule pointer-events-none invisible absolute top-0 left-0 border-l border-dashed"
                data-glass-skip=""
                ref={guide}
                style={{ height: plot.height }}
            />
            {lens === undefined ? null : (
                <GlassLens
                    animated={animated}
                    // The rim stands in for the glass until it has loaded.
                    className="invisible before:shadow-[inset_0_0_0_1px_var(--color-app-edge)]! data-morphing:before:opacity-100! data-morphing:after:opacity-0! data-morphing:[&>canvas]:opacity-0!"
                    height={size}
                    key={size}
                    ref={glass}
                    width={size}
                    x={0}
                    y={0}
                />
            )}
            <span
                aria-hidden
                className="border-app-bg pointer-events-none invisible absolute -top-1.25 -left-1.25 size-2.5 rounded-full border-2"
                data-glass-skip=""
                ref={marker}
                style={{ background: shown.color }}
            />
            {shown.children ? (
                <div
                    className="pointer-events-none invisible absolute top-0 left-0 w-max max-w-full"
                    data-glass-skip=""
                    ref={tip}
                >
                    {shown.children}
                </div>
            ) : null}
        </>
    );
}
