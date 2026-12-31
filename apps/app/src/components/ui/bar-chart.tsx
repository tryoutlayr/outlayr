import { useEventListener, useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useBox } from "@outlayr/shared/use-box";
import { useId, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, RefObject } from "react";

import { spokenRow } from "@/lib/chart-speech";
import { cn } from "@/lib/utils";

import { barGeometry, barPath, barTicks, labelSize, placeTip } from "./bar-geometry";
import type { LabelInk } from "./bar-geometry";
import { useChartAnimated } from "./chart-motion";

/** The last bar starts to rise this long after the first, times `(bars - 1) / bars`. */
const STAGGER = 315;
const SVG_ACCESSIBILITY = { role: "img", tabIndex: 0 };

export interface Bar {
    amount: number;
    fill: string;
    key: string;
    /** Printed under the bar. */
    label: string;
    /** Heads the bar's reading. */
    title: string;
}

interface Reading {
    by: "keyboard" | "pointer";
    /** A click or Enter holds a reading in place, and makes its text selectable. */
    pinned: boolean;
    shown: boolean;
    slot: number;
    /** Whether it comes from another bar. From nowhere, it appears in place. */
    travels: boolean;
}

const NOTHING_READ: Reading = { by: "pointer", pinned: false, shown: false, slot: 0, travels: false };

function useReading(plot: RefObject<HTMLElement | null>) {
    const [reading, setReading] = useState(NOTHING_READ);
    const read = (slot: number, by: Reading["by"], pinned = false) =>
        setReading((last) =>
            last.shown && last.slot === slot && last.by === by && last.pinned === pinned
                ? last
                : { by, pinned, shown: true, slot, travels: last.shown }
        );
    const clear = () => setReading((last) => (last.shown ? { ...last, pinned: false, shown: false } : last));
    // Focus may be anywhere while a reading is pinned or held by the mouse, so these listen on the page.
    useEventListener(
        (listener) => {
            if (!reading.shown) {
                return () => undefined;
            }
            document.addEventListener("keydown", listener);
            document.addEventListener("pointerdown", listener, true);
            return () => {
                document.removeEventListener("keydown", listener);
                document.removeEventListener("pointerdown", listener, true);
            };
        },
        (event: globalThis.KeyboardEvent | globalThis.PointerEvent) => {
            const dismisses =
                "key" in event
                    ? event.key === "Escape"
                    : event.target instanceof Node && !plot.current?.contains(event.target);
            if (dismisses) {
                clear();
            }
        },
        [reading.shown]
    );
    return { clear, read, reading };
}

/** Measures the glyphs themselves, not their line boxes, so the bars get every pixel the labels leave. */
function inkOf(element: HTMLElement, size: number, amounts: readonly string[], labels: readonly string[]): LabelInk {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) {
        return { above: size / 2, below: size / 4, left: size * 4 };
    }
    const { direction, fontFamily, fontStyle, fontWeight, letterSpacing } = getComputedStyle(element);
    context.font = `${fontStyle} ${fontWeight} ${size}px ${fontFamily}`;
    context.letterSpacing = letterSpacing === "normal" ? "0px" : letterSpacing;
    context.direction = direction === "rtl" ? "rtl" : "ltr";
    context.textAlign = "center";
    const below = Math.max(...labels.map((label) => context.measureText(label).actualBoundingBoxDescent));
    context.textAlign = "end";
    context.textBaseline = "middle";
    return {
        above: context.measureText(amounts.at(-1) ?? "").actualBoundingBoxAscent,
        below,
        left: Math.max(...amounts.map((amount) => context.measureText(amount).actualBoundingBoxLeft)),
    };
}

/** Null until the chart is on the page, where the labels have a font to be measured in. */
function useLabelInk(
    plot: RefObject<HTMLElement | null>,
    size: number,
    amounts: readonly string[],
    labels: readonly string[]
) {
    const [ink, setInk] = useState<LabelInk | null>(null);
    const measure = () => {
        if (plot.current) {
            const next = inkOf(plot.current, size, amounts, labels);
            setInk((last) =>
                last?.above === next.above && last.below === next.below && last.left === next.left ? last : next
            );
        }
    };
    useLayoutMirror([size, amounts.join("\n"), labels.join("\n")], () => {
        measure();
        return undefined;
    });
    useEventListener((listener) => {
        document.fonts.addEventListener("loadingdone", listener);
        // The font may have arrived between the first measure and this.
        listener();
        return () => document.fonts.removeEventListener("loadingdone", listener);
    }, measure);
    return ink;
}

interface BarChartProps {
    /** Width over height. */
    aspect: number;
    bars: readonly Bar[];
    formatValue: (amount: number) => string;
    label: string;
    /** What the bars count, beside the amount in a reading. */
    name: string;
}

/** Amounts side by side, each read with the pointer, a tap or the arrow keys. */
export function BarChart({ aspect, bars, formatValue, label, name }: BarChartProps) {
    const animated = useChartAnimated();
    const [plot, { width }] = useBox();
    // Not the measured height, which comes in whole pixels and would squeeze the drawing by the rest.
    const box = { height: width / aspect, width };
    const svg = useRef<SVGSVGElement>(null);
    const tip = useRef<HTMLOutputElement>(null);
    const clip = useId();
    const { clear, read, reading } = useReading(plot);
    const amounts = bars.map((bar) => bar.amount);
    const ticks = barTicks(amounts);
    const size = labelSize(box);
    const ink = useLabelInk(
        plot,
        size,
        ticks.map(formatValue),
        bars.map((bar) => bar.label)
    );
    const geometry = ink && width > 0 ? barGeometry({ amounts, box, ink, ticks }) : null;
    const current = bars[reading.slot];
    const anchor = geometry?.bars[reading.slot];

    // Only new amounts travel: a bar that eased after a resize would trail the window's edge.
    useLayoutMirror([aspect, width], () => {
        const element = svg.current;
        if (element) {
            element.dataset.resizing = "";
            element.getBoundingClientRect();
            delete element.dataset.resizing;
        }
        return undefined;
    });
    useLayoutMirror([anchor?.center, anchor?.top, current, reading, width], () => {
        if (!tip.current || !anchor) {
            return undefined;
        }
        // Offset sizes leave out the scale it appears with.
        const drawn = { height: tip.current.offsetHeight, width: tip.current.offsetWidth };
        const place = placeTip({ x: anchor.center, y: anchor.top }, drawn, box);
        // Between two pixels its border and text would blur.
        tip.current.style.translate = `${Math.round(place.x)}px ${Math.round(place.y)}px`;
        return undefined;
    });

    const slotUnder = (event: MouseEvent<SVGSVGElement>) =>
        geometry?.slotAt(event.clientX - event.currentTarget.getBoundingClientRect().left) ?? 0;

    function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
        const from = reading.shown ? reading.slot : null;
        const step = (by: number) => (from === null ? 0 : Math.max(0, Math.min(from + by, bars.length - 1)));
        let slot = from;
        let { pinned } = reading;
        switch (event.key) {
            case "ArrowDown":
            case "ArrowRight": {
                slot = step(1);
                break;
            }
            case "ArrowLeft":
            case "ArrowUp": {
                slot = step(-1);
                break;
            }
            case "End": {
                slot = bars.length - 1;
                break;
            }
            case "Home": {
                slot = 0;
                break;
            }
            case " ":
            case "Enter": {
                pinned = !pinned;
                break;
            }
            default: {
                return;
            }
        }
        if (slot !== null) {
            event.preventDefault();
            read(slot, "keyboard", pinned);
        }
    }

    function leave(by: Reading["by"]) {
        if (reading.by === by && !reading.pinned) {
            clear();
        }
    }

    const handlers = {
        onBlur: () => leave("keyboard"),
        onClick: (event: MouseEvent<SVGSVGElement>) => read(slotUnder(event), "pointer", !reading.pinned),
        onFocus: (event: FocusEvent<SVGSVGElement>) => {
            // A press focuses the chart too, on its way to reading the bar it landed on.
            if (!reading.shown && event.currentTarget.matches(":focus-visible")) {
                read(0, "keyboard");
            }
        },
        onKeyDown,
        onMouseLeave: () => leave("pointer"),
        onPointerCancel: () => leave("pointer"),
        onPointerMove: (event: PointerEvent<SVGSVGElement>) => {
            if (!reading.pinned) {
                read(slotUnder(event), "pointer");
            }
        },
    };

    return (
        <div className="text-foreground relative w-full" data-slot="bar-chart" style={{ aspectRatio: aspect }}>
            <ul aria-label={label} className="sr-only">
                {bars.map((bar) => (
                    <li key={bar.key}>{spokenRow(bar.title, [[name, formatValue(bar.amount)]])}</li>
                ))}
            </ul>
            <div className="absolute inset-0 touch-pan-y text-xs" data-slot="bar-chart-plot" ref={plot}>
                {geometry ? (
                    <svg
                        {...SVG_ACCESSIBILITY}
                        {...handlers}
                        aria-label={label}
                        aria-roledescription="chart"
                        className="group/bars focus-visible:ring-ring block size-full overflow-visible rounded-lg outline-none focus-visible:ring-2"
                        data-still={animated ? undefined : ""}
                        ref={svg}
                        style={{ "--baseline": `${geometry.baseline}px` }}
                        viewBox={`0 0 ${box.width} ${box.height}`}
                    >
                        <clipPath id={clip}>
                            <rect height={geometry.baseline} width={box.width} />
                        </clipPath>
                        <g aria-hidden clipPath={`url(#${clip})`}>
                            {/* Every bar is as tall as the chart and slides behind the baseline, so growing is a move.
                            Keyed by place: another month's amounts change the bars that are there. */}
                            {geometry.bars.map(({ left, top }, slot) => (
                                <path
                                    className="animate-[bar-chart-rise_385ms_cubic-bezier(0.333,0.667,0.667,1)_backwards] [transition:transform_500ms_cubic-bezier(0.333,0.667,0.667,1),fill-opacity_120ms_cubic-bezier(0.333,0.667,0.667,1)] group-data-resizing/bars:transition-none group-data-still/bars:animate-none group-data-still/bars:transition-none"
                                    d={barPath(left, geometry.barWidth, geometry.height)}
                                    fill={bars[slot]?.fill}
                                    fillOpacity={reading.shown && reading.slot !== slot ? 0.3 : 1}
                                    key={slot}
                                    style={{
                                        animationDelay: `${(slot / bars.length) * STAGGER}ms`,
                                        transform: `translateY(${top}px)`,
                                    }}
                                />
                            ))}
                        </g>
                        <g aria-hidden className="fill-muted-foreground" fontSize={size}>
                            {geometry.bars.map(({ center }, slot) => (
                                <text key={slot} textAnchor="middle" x={center} y={geometry.labelY}>
                                    {bars[slot]?.label}
                                </text>
                            ))}
                            {geometry.ticks.map(({ amount, y }) => (
                                <text dominantBaseline="middle" key={amount} textAnchor="end" x={geometry.tickX} y={y}>
                                    {formatValue(amount)}
                                </text>
                            ))}
                        </g>
                    </svg>
                ) : null}
                {geometry && current ? (
                    <output
                        aria-label={`${current.title}\n${name}: ${formatValue(current.amount)}`}
                        className={cn(
                            "bg-popover text-popover-foreground pointer-events-none invisible absolute top-0 left-0 z-1 max-w-[min(24rem,80%)] scale-96 rounded-xl border px-[0.55rem] py-[0.4rem] wrap-anywhere opacity-0 shadow-lg select-none [font:500_0.75rem/1.3_system-ui,sans-serif]",
                            "transition-[opacity,scale,visibility] duration-160 ease-[cubic-bezier(0.333,0.667,0.667,1)] data-shown:visible data-shown:scale-100 data-shown:opacity-100 data-travels:transition-[opacity,scale,translate,visibility]",
                            "data-pinned:pointer-events-auto data-pinned:select-text data-still:transition-none"
                        )}
                        data-pinned={reading.pinned ? "" : undefined}
                        data-shown={reading.shown ? "" : undefined}
                        data-still={animated ? undefined : ""}
                        data-travels={reading.travels ? "" : undefined}
                        ref={tip}
                    >
                        <span className="mb-[0.3rem] block font-[650]">{current.title}</span>
                        <span
                            aria-hidden
                            className="grid grid-cols-[0.55rem_minmax(0,1fr)_auto] items-center gap-x-[0.4rem]"
                        >
                            <span
                                className="size-[0.55rem] rounded-[0.15rem] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]"
                                style={{ background: current.fill }}
                            />
                            <span>{name}</span>
                            <span className="text-right whitespace-nowrap tabular-nums">
                                {formatValue(current.amount)}
                            </span>
                        </span>
                    </output>
                ) : null}
            </div>
        </div>
    );
}
