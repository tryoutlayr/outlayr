import { useEventListener, useLatest, useLayoutMirror, useOnUnmount, useTimers } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, RefObject, TouchEvent } from "react";

import { GlassLens } from "@/components/ui/glass";
import { repaintGlass, restGlass } from "@/lib/glass/load";
import { createSpring } from "@/lib/spring";

import type { PacePoint } from "./pace";
import { clamp } from "./pace-geometry";
import type { PaceCurve, PaceGeometry } from "./pace-geometry";
import { useTracker } from "./pace-tracker";

const COMPACT_WIDTH = 480;
const SETTLE_DELAY = 110;
/** A resting hand trembles. The lens leaves a day only once the pointer means it. */
const STILL = 4;
const TOUCH_SLOP = 6;
/** The new picture of the chart loads as an image. Until then the glass still holds the old line. */
const PICTURE_DELAY = 80;

export interface PaceReading {
    day: string;
    rows: { amount: string; label: string }[];
    /** The same day in words, with both dates in full. */
    spoken: string;
}

interface Placement {
    below: number;
    left: number;
}

/** How far each side of the lens is from holding the card. Zero or more means it fits. */
function better(current: number, here: number, there: number) {
    return here < 0 && there > here + STILL ? 1 - current : current;
}

export function usePaceLens({
    animated,
    curve,
    geometry,
    points,
    read,
    right,
}: {
    animated: boolean;
    curve: PaceCurve;
    geometry: PaceGeometry;
    points: readonly PacePoint[];
    read: (point: PacePoint) => PaceReading;
    /** Where the line ends. The month totals start after it, so the card stops here. */
    right: number;
}) {
    const { plot } = geometry;
    const compact = geometry.width < COMPACT_WIDTH;
    const diameter = compact ? 68 : 86;
    const gap = diameter / 2 + (compact ? 4 : 9);
    const cardWidth = Math.min(right - plot.x, compact ? 156 : 162);
    const floor = plot.y + plot.height;
    const lens = useRef<HTMLSpanElement>(null);
    const dot = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const spoken = useRef<HTMLDivElement>(null);
    const timers = useTimers();
    const pictured = useTimers();
    const line = useRef(curve);
    const snapshot = useRef(0);
    const reading = useRef<number | null>(null);
    const aim = useRef(0);
    const measured = useRef(geometry.width);
    const cardHeight = useRef(0);
    const side = useRef<Placement>({ below: 0, left: 0 });
    const over = useRef(0);
    const heading = useRef<Placement>({ below: 0, left: 0 });
    const mode = useRef<"keyboard" | "pointer" | null>(null);
    const keyboard = useRef<number | null>(null);
    const rested = useRef<number | null>(null);
    const touch = useRef<{ x: number; y: number; scrubbing: boolean } | null>(null);

    const write = (index: number) => {
        const point = points[index];
        const tip = card.current;
        if (!point || !tip || reading.current === index) {
            return;
        }
        reading.current = index;
        const { day, rows } = read(point);
        const figures = [day, ...rows.flatMap((row) => [row.label, row.amount])];
        for (const [at, field] of tip.querySelectorAll("[data-figure]").entries()) {
            field.textContent = figures[at] ?? "";
        }
        cardHeight.current = tip.offsetHeight;
    };

    const motion = useTracker(animated, ({ reveal, x }) => {
        const glass = lens.current;
        if (!glass || !dot.current || !card.current) {
            return;
        }
        const y = line.current.yAt(x);
        if (reveal && y === undefined) {
            return;
        }
        for (const node of [glass, dot.current, card.current]) {
            node.style.visibility = reveal ? "visible" : "hidden";
        }
        restGlass(glass, !reveal);
        // A hidden lens may stand off the line, for example before its first use.
        if (y === undefined || !reveal) {
            // Full size while hidden keeps the glass compiled and its picture of the chart ready for the next hover.
            glass.style.transform = "";
            reading.current = null;
            return;
        }
        write(geometry.nearestIndex(x));
        const height = cardHeight.current;
        const left = clamp(
            x + gap - side.current.left * (cardWidth + 2 * gap),
            plot.x,
            Math.max(plot.x, right - cardWidth)
        );
        // Where the card has no room beside the lens, it swings around it instead of covering it.
        over.current = clamp(Math.min(x + gap - left, left + cardWidth - x + gap) / gap, 0, 1);
        const swing = over.current * (2 - over.current) * (height / 2 + gap) * (2 * side.current.below - 1);
        const top = clamp(y + swing - height / 2, 0, floor - height);
        card.current.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
        card.current.style.opacity = String(reveal);
        dot.current.style.transform = `translate(${x}px, ${y}px) scale(${reveal})`;
        glass.style.transform = `translate(${x - diameter / 2}px, ${y - diameter / 2}px) scale(${reveal})`;
        repaintGlass(glass);
    });
    // Slower than the pointer's spring, so the card is seen crossing to the other side.
    const turned = useLatest((next: Placement) => {
        side.current = next;
        motion.redraw();
    });
    const [turn] = useState(() => createSpring({ below: 0, left: 0 }, "settle", (next) => turned.current(next)));
    useOnUnmount(turn.stop);

    const travel = (x: number, glide = animated) => {
        const y = curve.yAt(x);
        if (y === undefined) {
            return;
        }
        aim.current = geometry.nearestIndex(x);
        const fresh = !motion.shown();
        if (fresh) {
            // The card's height decides where it goes, so it is filled in before the first frame.
            write(aim.current);
        }
        const reach = gap + cardWidth;
        const beside = { left: x - reach - plot.x, right: right - x - reach };
        const height = gap + cardHeight.current;
        const above = y - height;
        const below = floor - y - height;
        const last = fresh ? { below: 0, left: 0 } : heading.current;
        const next = {
            below: last.below ? better(1, below, above) : better(0, above, below),
            left: last.left ? better(1, beside.left, beside.right) : better(0, beside.right, beside.left),
        };
        heading.current = next;
        if (fresh || !glide) {
            turn.jump(next);
        } else {
            if (!over.current && next.below !== side.current.below) {
                // Beside the lens this shows nothing. Turning it on the way across would drag the card over the glass.
                turn.jump({ below: next.below, left: side.current.left });
            }
            turn.to(next);
        }
        motion.show({ x }, glide);
    };
    const hide = () => {
        timers.clear();
        mode.current = null;
        rested.current = null;
        if (spoken.current) {
            spoken.current.textContent = "";
        }
        motion.hide(animated);
    };
    const hidePointer = () => {
        if (mode.current === "pointer") {
            hide();
        }
    };
    /** Only the day that was asked for, not the ones the lens passes on its way. */
    const speak = (point: PacePoint) => {
        const text = read(point).spoken;
        if (spoken.current && spoken.current.textContent !== text) {
            spoken.current.textContent = text;
        }
    };
    const select = (index: number) => {
        const x = geometry.xAt(index);
        const point = points[index];
        if (x === undefined || !point) {
            return;
        }
        timers.clear();
        rested.current = null;
        keyboard.current = index;
        mode.current = "keyboard";
        travel(x);
        speak(point);
    };
    const follow = (x: number) => {
        const day = geometry.xAt(geometry.nearestIndex(x));
        if (day === undefined || (rested.current !== null && Math.abs(x - rested.current) < STILL)) {
            return;
        }
        timers.clear();
        rested.current = null;
        mode.current = "pointer";
        if (!animated || points.length === 1) {
            travel(day);
            return;
        }
        travel(x);
        timers.after(SETTLE_DELAY, () => {
            rested.current = x;
            travel(day);
        });
    };
    const locate = (point: { clientX: number; clientY: number }, svg: SVGSVGElement) => {
        const rect = svg.getBoundingClientRect();
        return {
            x: ((point.clientX - rect.left) * geometry.width) / rect.width,
            y: ((point.clientY - rect.top) * geometry.height) / rect.height,
        };
    };
    const onMouse = (event: MouseEvent<SVGSVGElement>) => {
        const { x, y } = locate(event, event.currentTarget);
        if (x < plot.x || x > plot.x + plot.width || y < plot.y || y > floor) {
            hidePointer();
        } else {
            follow(x);
        }
    };
    const onTouchStart = (event: TouchEvent<SVGSVGElement>) => {
        const first = event.touches.item(0);
        touch.current =
            first && event.touches.length === 1 ? { x: first.clientX, y: first.clientY, scrubbing: false } : null;
    };
    const onTouchMove = (event: TouchEvent<SVGSVGElement>) => {
        const first = event.touches.item(0);
        const start = touch.current;
        if (!first || !start) {
            return;
        }
        if (!start.scrubbing) {
            const across = Math.abs(first.clientX - start.x);
            const along = Math.abs(first.clientY - start.y);
            if (Math.max(across, along) < TOUCH_SLOP) {
                return;
            }
            if (along >= across) {
                touch.current = null;
                hidePointer();
                return;
            }
            start.scrubbing = true;
        }
        const { x, y } = locate(first, event.currentTarget);
        // A finger that slides off the plot keeps the last day.
        if (y >= plot.y && y <= floor) {
            follow(clamp(x, plot.x, plot.x + plot.width));
        }
    };
    const endTouch = () => {
        touch.current = null;
    };
    const blurChart = () => {
        if (mode.current === "keyboard") {
            hide();
        }
    };
    const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
        const index = keyboard.current ?? 0;
        if (event.key === "Enter") {
            if (mode.current === "keyboard") {
                hide();
            } else {
                select(index);
            }
        } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            select(index + (event.key === "ArrowRight" ? 1 : -1));
        }
    };

    // On the document: the pointer can show the lens while focus is elsewhere.
    useEventListener(
        (listener: (event: globalThis.KeyboardEvent) => void) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event) => {
            if (event.key === "Escape") {
                hide();
            }
        }
    );
    const series = points.map((point) => `${point.day}/${point.spent}/${point.previous}`).join(",");
    useLayoutMirror([geometry.width, geometry.height, series, animated], () => {
        const resized = measured.current !== geometry.width;
        measured.current = geometry.width;
        reading.current = null;
        if (keyboard.current !== null) {
            keyboard.current = clamp(keyboard.current, 0, points.length - 1);
        }
        // An open lens keeps its place and reads the new line.
        if (motion.shown()) {
            timers.clear();
            const x = geometry.xAt(Math.min(aim.current, points.length - 1));
            if (x !== undefined) {
                travel(x, animated && !resized);
            }
        } else if (resized) {
            // One still closing would shrink at a place that is no longer on the line.
            motion.finish();
        }
    });
    // The same day can read differently, for example when another device hides the cents.
    useLayoutMirror([read], () => {
        if (motion.shown()) {
            reading.current = null;
            motion.redraw();
        }
        const chosen = points[keyboard.current ?? -1];
        if (chosen && mode.current === "keyboard") {
            speak(chosen);
        }
    });

    return {
        drawLens: (next: PaceCurve, moving: boolean) => {
            line.current = next;
            const glass = lens.current;
            if (glass) {
                pictured.clear();
                if (moving) {
                    // The glass shows a cached picture of the chart, so a moving line shows through the plain lens.
                    glass.dataset.morphing = "";
                } else {
                    snapshot.current += 1;
                    glass.dataset.glassRevision = String(snapshot.current);
                    repaintGlass(glass);
                    pictured.after(PICTURE_DELAY, () => {
                        delete glass.dataset.morphing;
                    });
                }
            }
            motion.redraw();
        },
        handlers: {
            onBlur: blurChart,
            onClick: blurChart,
            onFocus: () => {
                // Only the first focus opens the lens; clicking or tabbing back must not reopen the last day.
                if (keyboard.current === null) {
                    if (mode.current) {
                        keyboard.current = aim.current;
                    } else {
                        select(0);
                    }
                }
            },
            onKeyDown,
            onMouseEnter: onMouse,
            onMouseLeave: hidePointer,
            onMouseMove: onMouse,
            onTouchCancel: endTouch,
            onTouchEnd: endTouch,
            onTouchMove,
            onTouchStart,
        },
        parts: { animated, card, cardWidth, diameter, dot, lens, spoken },
    };
}

function Figures({ tone }: { tone: string }) {
    return (
        <div className="dash-figure flex items-center gap-1.5">
            <span className={`size-1.5 shrink-0 rounded-full ${tone}`} />
            <span className="text-app-muted min-w-0 truncate" data-figure="" />
            <span className="ms-auto font-medium wrap-anywhere" data-figure="" />
        </div>
    );
}

export function PaceLens({
    animated,
    card,
    cardWidth,
    compare,
    diameter,
    dot,
    lens,
    spoken,
}: {
    animated: boolean;
    card: RefObject<HTMLDivElement | null>;
    cardWidth: number;
    compare: boolean;
    diameter: number;
    dot: RefObject<HTMLDivElement | null>;
    lens: RefObject<HTMLSpanElement | null>;
    spoken: RefObject<HTMLDivElement | null>;
}) {
    return (
        <>
            <GlassLens
                animated={animated}
                className="invisible data-morphing:before:opacity-100! data-morphing:after:opacity-0! data-morphing:[&>canvas]:opacity-0!"
                height={diameter}
                ref={lens}
                width={diameter}
                x={0}
                y={0}
            />
            <div
                className="bg-app-trace border-app-bg pointer-events-none invisible absolute top-[-5.5px] left-[-5.5px] size-[11px] rounded-full border-2"
                data-glass-skip=""
                ref={dot}
            />
            <div
                aria-hidden
                className="border-app-edge bg-app-float text-app-ink text-app-caption rounded-app-lg pointer-events-none invisible absolute top-0 left-0 z-10 border px-2.5 py-2 leading-relaxed shadow-(--shadow-app-popover)"
                data-glass-skip=""
                ref={card}
                style={{ width: cardWidth }}
            >
                <div className="dash-figure font-semibold" data-figure="" />
                <Figures tone="bg-app-trace" />
                {compare ? <Figures tone="bg-app-ghost" /> : null}
            </div>
            <div aria-live="polite" className="sr-only" data-glass-skip="" ref={spoken} />
        </>
    );
}
