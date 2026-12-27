import type { PacePoint } from "./pace";
import { Fade, usePresence } from "./pace-fade";
import type { PaceCurve, PaceGeometry } from "./pace-geometry";

const STEM = 20;
const TEXT_LIFT = 4;
const TEXT_ASCENT = 10;
const MONO_CHAR_WIDTH = 7.5;
const MAX_CHARS = 14;
/** Room between a callout and a month total beside it. Any closer and the two read as one line. */
const LABEL_GAP = 24;

export interface AnnotationCallout {
    amount: string;
    day: string;
    label: string;
    point: PacePoint;
}

interface PlacedCallout {
    amount: string;
    anchor: "end" | "middle" | "start";
    id: string;
    label: string;
    /** On a chart of one day, which has no line to ride. */
    single: boolean;
    textX: number;
    textY: number;
    x: number;
    y: number;
}

interface Row {
    bottom: number;
    top: number;
}

export function labelWidth(label: string) {
    return label.length * MONO_CHAR_WIDTH;
}

export function truncate(text: string, max: number) {
    if (text.length <= max) {
        return text;
    }
    return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function placeCallouts(
    callouts: readonly AnnotationCallout[],
    { width, xOf, yOf }: PaceGeometry,
    endX: number | undefined,
    totals: readonly Row[],
    single: boolean
) {
    // The month totals take the room past the last day.
    const room = endX ?? width;
    return callouts.flatMap(({ amount, day, label: name, point }): PlacedCallout[] => {
        const x = xOf(point.day);
        const y = yOf(point.spent);
        if (x === undefined || y === undefined) {
            return [];
        }
        const label = truncate(name, MAX_CHARS);
        // Mono width overestimates the sans label, so a centred callout that fits really does.
        const half = labelWidth(`${label} ${amount}`) / 2;
        let anchor: PlacedCallout["anchor"] = "middle";
        let textX = x;
        let right = x + half;
        if (x - half < 0 || right > room) {
            anchor = x + half * 2 <= room ? "start" : "end";
            // With no room on either side, as on a phone's one-day chart, the text runs on above the totals.
            textX = anchor === "start" ? x : Math.min(width, Math.max(x, half * 2));
            right = anchor === "start" ? x + half * 2 : textX;
        }
        let textY = y - STEM - TEXT_LIFT;
        if (right > room - LABEL_GAP) {
            for (const { bottom, top } of totals.toSorted((a, b) => b.top - a.top)) {
                if (textY > top && textY - TEXT_ASCENT < bottom) {
                    textY = top - TEXT_LIFT;
                }
            }
        }
        return [{ amount, anchor, id: `${day}/${label}/${amount}`, label, single, textX, textY, x, y }];
    });
}

/** Moves a callout with a line that is still on its way to `lineY`, and keeps its text inside the chart. */
export function carryCallout(group: SVGGElement, lineY: number | undefined) {
    const stem = group.querySelector("line");
    const text = group.querySelector("text");
    if (!stem || !text) {
        return;
    }
    const textY = Number(text.getAttribute("y"));
    const shift = lineY === undefined ? 0 : lineY - stem.y2.baseVal.value;
    const nudge = Math.max(0, TEXT_ASCENT - textY - shift);
    group.style.translate = shift ? `0 ${shift}px` : "";
    text.style.translate = nudge ? `0 ${nudge}px` : "";
    stem.setAttribute("y1", String(textY + TEXT_LIFT + nudge));
}

export function PaceCallouts({
    animated,
    curve,
    placed,
    single,
    width,
}: {
    animated: boolean;
    curve: PaceCurve;
    placed: readonly PlacedCallout[];
    single: boolean;
    width: number;
}) {
    const { drop, shown } = usePresence(placed, animated, width);
    return shown.map(({ enters, item, leaving }) => {
        const { amount, anchor, id, label, textX, x } = item;
        // One on its way out rides to the new line, or fades where it stood if either side has no line.
        const rides = !leaving || !(single || item.single);
        const y = leaving && rides ? (curve.yAt(x) ?? item.y) : item.y;
        const textY = Math.max(TEXT_ASCENT, item.textY + y - item.y);
        return (
            <Fade
                animated={animated}
                data-callout={rides ? id : undefined}
                enters={enters}
                key={id}
                leaving={leaving}
                onGone={() => drop(id)}
            >
                <line stroke="var(--color-app-strong)" strokeWidth={1} x1={x} x2={x} y1={textY + TEXT_LIFT} y2={y} />
                <text
                    className="text-app-caption font-medium"
                    fill="var(--color-app-ink)"
                    textAnchor={anchor}
                    x={textX}
                    y={textY}
                >
                    {label ? <tspan>{label}</tspan> : null}
                    <tspan className="dash-figure font-normal" dx={label ? 4 : 0}>
                        {amount}
                    </tspan>
                </text>
            </Fade>
        );
    });
}
