import { useLatest, useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef } from "react";

import { createSpring } from "@/lib/spring";

import { carryCallout } from "./pace-callouts";
import { areaPath, END_LABEL_HEIGHT, monotoneCurve } from "./pace-geometry";
import type { CurvePoint, PaceCurve, PaceGeometry } from "./pace-geometry";

const LANDED = 0.25;
const LANDED_SPEED = 8;

interface Lines {
    ends: { current: number | undefined; previous: number | undefined };
    previous: CurvePoint[];
    spent: CurvePoint[];
}

type Heights = Readonly<Record<string, number>>;

/** Every day of both lines, so neither loses a corner when the months differ in length. */
function sharedDays(from: readonly CurvePoint[], to: readonly CurvePoint[]) {
    const days = [...from, ...to].map(({ x }) => x).toSorted((a, b) => a - b);
    return days.filter((x, index) => index === 0 || x - (days[index - 1] ?? 0) > 0.01);
}

/** A total that one side lacks keeps its height, because it fades where it stands. What both lack is left out. */
function heightsOn(days: readonly number[], lines: Lines, other: Lines, floor: number): Heights {
    const heights = new Map<string, number>();
    for (const name of ["previous", "spent"] as const) {
        const { yAt } = monotoneCurve(lines[name]);
        if (lines[name].length + other[name].length > 0) {
            for (const [index, x] of days.entries()) {
                heights.set(`${name}${index}`, yAt(x) ?? floor);
            }
        }
    }
    for (const tone of ["current", "previous"] as const) {
        const top = lines.ends[tone] ?? other.ends[tone];
        if (top !== undefined) {
            heights.set(tone, top);
        }
    }
    return Object.fromEntries(heights);
}

function linesAt(days: readonly number[], heights: Heights): Lines {
    const line = (name: "previous" | "spent") =>
        days.flatMap((x, index): CurvePoint[] => {
            const y = heights[`${name}${index}`];
            return y === undefined ? [] : [{ x, y }];
        });
    return {
        ends: { current: heights.current, previous: heights.previous },
        previous: line("previous"),
        spent: line("spent"),
    };
}

/** Moves the drawn lines to their new heights. React draws where they land, which is what the server sends. */
export function usePaceMorph({
    animated,
    drawLens,
    geometry: { height, plot, width },
    lines,
}: {
    animated: boolean;
    drawLens: (curve: PaceCurve, moving: boolean) => void;
    geometry: PaceGeometry;
    lines: Lines;
}) {
    const area = useRef<SVGPathElement>(null);
    const spent = useRef<SVGPathElement>(null);
    const previous = useRef<SVGPathElement>(null);
    const end = useRef<SVGCircleElement>(null);
    const labels = useRef<SVGSVGElement>(null);
    const drawn = useRef({ height, lines, width });
    const trip = useRef<{ goal: Heights; grid: string; spring: ReturnType<typeof createSpring<string>> } | null>(null);
    const floor = plot.y + plot.height;

    const draw = useLatest((now: Lines, moving: boolean) => {
        drawn.current = { height, lines: now, width };
        const curve = monotoneCurve(now.spent);
        spent.current?.setAttribute("d", curve.path);
        area.current?.setAttribute("d", areaPath(curve.path, plot));
        previous.current?.setAttribute("d", monotoneCurve(now.previous).path);
        end.current?.setAttribute("cy", String(now.spent.at(-1)?.y ?? floor));
        for (const tone of ["current", "previous"] as const) {
            const total = labels.current?.querySelector<SVGGElement>(`[data-end=${tone}]`);
            const top = now.ends[tone];
            if (total) {
                total.style.translate = moving && top !== undefined ? `0 ${top - Number(total.dataset.top)}px` : "";
            }
        }
        // When the two totals trade places, last period's fades while they cross.
        const apart = Math.abs((now.ends.current ?? 0) - (now.ends.previous ?? 0)) / END_LABEL_HEIGHT;
        labels.current
            ?.querySelector<SVGGElement>("[data-end=previous]")
            ?.style.setProperty("opacity", moving ? String(Math.min(1, apart ** 2)) : "");
        for (const group of labels.current?.querySelectorAll<SVGGElement>("[data-callout]") ?? []) {
            const x = group.querySelector("line")?.x1.baseVal.value;
            carryCallout(group, moving && x !== undefined ? curve.yAt(x) : undefined);
        }
        drawLens(curve, moving);
    });
    const land = useLatest(() => {
        trip.current?.spring.stop();
        trip.current = null;
        draw.current(lines, false);
    });

    const heights = [...lines.spent, ...lines.previous].map(({ y }) => y);
    useLayoutMirror(
        [width, height, animated, lines.spent.length, lines.ends.current, lines.ends.previous, heights.join(",")],
        () => {
            const from = drawn.current;
            const resized = from.width !== width || from.height !== height;
            if (!animated || resized || from.lines.spent.length < 2 || lines.spent.length < 2) {
                land.current();
                return;
            }
            if (from.lines === lines) {
                return;
            }
            const days = sharedDays(from.lines.spent, lines.spent);
            const goal = heightsOn(days, lines, from.lines, floor);
            const grid = [...days, ...Object.keys(goal)].join(",");
            draw.current(from.lines, true);
            if (trip.current?.grid === grid) {
                trip.current.goal = goal;
                trip.current.spring.to(goal);
                return;
            }
            trip.current?.spring.stop();
            const spring = createSpring(heightsOn(days, from.lines, lines, floor), "glide", (now, speed) => {
                const target = trip.current?.goal ?? goal;
                const near = Object.entries(target).every(([key, y]) => Math.abs((now[key] ?? y) - y) < LANDED);
                if (near && speed < LANDED_SPEED) {
                    // The last quarter pixel takes as long as the trip, and the glass waits for the line to stop.
                    land.current();
                } else {
                    draw.current(linesAt(days, now), true);
                }
            });
            trip.current = { goal, grid, spring };
            spring.to(goal);
        }
    );
    useOnUnmount(() => trip.current?.spring.stop());

    return { area, end, labels, previous, spent };
}
