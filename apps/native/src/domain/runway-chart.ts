import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";

import { roundAxisDomain } from "@/theme/chart";

import type { RunwayMonth, RunwayRow } from "./runway";

export const RUNWAY_CHART_HEIGHT = 210;
export const RUNWAY_CHART_LABEL_SIZE = 11;

const FONT_ADVANCE = 0.64;
const LINE_GAP = 3;
const DOT_STROKE = 10;
const DOT_RADIUS = 5;
const LABEL_GAP = 9;
/** Room for a ringed dot on the first or last day. */
const PLOT_INSET = 8;
const GRID_TICKS = 3;

export type RunwayDotKind = "income" | "neutral" | "outflow" | "reserve";

export interface RunwayDay {
    date: Date;
    dayOfMonth: number;
    opening: number;
    close: number;
    net: number;
    income: number;
    rows: RunwayRow[];
    dotKind: RunwayDotKind | null;
}

export interface RunwayChartLabels {
    axis: (date: Date, first: boolean) => string;
    grid: (value: number, step: number) => string;
    low: (amount: number) => string;
    outflow: (row: RunwayRow) => string;
    payday: (amount: number) => string;
}

export interface RunwayChartRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

export interface RunwayChartLabel extends RunwayChartRect {
    id: "low" | "outflow" | "payday";
    text: string;
}

export interface RunwayAxisTick extends RunwayChartRect {
    key: string;
    label: string;
}

export interface RunwayGridLine {
    value: number;
    y: number;
    label: string;
    labelRect: RunwayChartRect | null;
}

export interface RunwayChartDot {
    dayIndex: number;
    kind: RunwayDotKind;
    x: number;
    y: number;
}

export interface RunwayChartGeometry {
    width: number;
    height: number;
    plot: {
        bottom: number;
        left: number;
        right: number;
        top: number;
        x: (dayIndex: number) => number;
        y: (value: number) => number;
        zeroY: number;
    };
    areaPath: string;
    linePath: string;
    axis: RunwayAxisTick[];
    dots: RunwayChartDot[];
    grid: RunwayGridLine[];
    labels: RunwayChartLabel[];
    low: { dayIndex: number; x: number; y: number };
    days: RunwayDay[];
}

interface Segment {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}

function dotKindOf(rows: readonly RunwayRow[], net: number): RunwayDotKind | null {
    if (rows.length === 0) {
        return null;
    }
    if (rows.every((row) => row.source.kind === "reserve")) {
        return "reserve";
    }
    if (net > 0) {
        return "income";
    }
    if (net < 0) {
        return "outflow";
    }
    return "neutral";
}

export function buildRunwayDays(month: RunwayMonth, zone: LedgerZone): RunwayDay[] {
    const calendar = zonedCalendar(zone);
    const rowsByDay = new Map<string, RunwayRow[]>();
    for (const row of month.rows) {
        const key = calendar.dayKey(row.date.getTime());
        const bucket = rowsByDay.get(key);
        if (bucket) {
            bucket.push(row);
        } else {
            rowsByDay.set(key, [row]);
        }
    }
    const days: RunwayDay[] = [];
    let { opening } = month;
    for (
        let day = calendar.startOfDay(month.start);
        day.getTime() < month.end.getTime();
        day = calendar.nextDayStart(day.getTime())
    ) {
        const key = calendar.dayKey(day.getTime());
        const rows = rowsByDay.get(key) ?? [];
        const net = rows.reduce((sum, row) => sum + row.amount, 0);
        const income = rows.reduce((sum, row) => (row.amount > 0 ? sum + row.amount : sum), 0);
        const close = rows.at(-1)?.balance ?? opening;
        days.push({
            close,
            date: day,
            dayOfMonth: calendar.parts(day.getTime()).date,
            dotKind: dotKindOf(rows, net),
            income,
            net,
            opening,
            rows,
        });
        opening = close;
    }
    return days;
}

function labelSize(text: string, fontScale: number) {
    return {
        height: Math.ceil(RUNWAY_CHART_LABEL_SIZE * 1.25 * fontScale),
        width: Math.ceil(Math.max(1, text.length) * RUNWAY_CHART_LABEL_SIZE * FONT_ADVANCE * fontScale + 4),
    };
}

function rectsOverlap(a: RunwayChartRect, b: RunwayChartRect, gap = 0): boolean {
    return (
        a.left < b.left + b.width + gap &&
        a.left + a.width + gap > b.left &&
        a.top < b.top + b.height + gap &&
        a.top + a.height + gap > b.top
    );
}

function insideBounds(rect: RunwayChartRect, width: number, height: number): boolean {
    return rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= width && rect.top + rect.height <= height;
}

function orientation(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function segmentsCross(a: Segment, b: Segment): boolean {
    const o1 = orientation(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1);
    const o2 = orientation(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2);
    const o3 = orientation(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1);
    const o4 = orientation(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);
    // Touching endpoints count, so a label never grazes the line.
    return o1 * o2 <= 0 && o3 * o4 <= 0;
}

function segmentCrossesRect(segment: Segment, rect: RunwayChartRect): boolean {
    const left = rect.left - LINE_GAP;
    const right = rect.left + rect.width + LINE_GAP;
    const top = rect.top - LINE_GAP;
    const bottom = rect.top + rect.height + LINE_GAP;
    if (
        (segment.x1 >= left && segment.x1 <= right && segment.y1 >= top && segment.y1 <= bottom) ||
        (segment.x2 >= left && segment.x2 <= right && segment.y2 >= top && segment.y2 <= bottom)
    ) {
        return true;
    }
    const edges: Segment[] = [
        { x1: left, x2: right, y1: top, y2: top },
        { x1: right, x2: right, y1: top, y2: bottom },
        { x1: right, x2: left, y1: bottom, y2: bottom },
        { x1: left, x2: left, y1: bottom, y2: top },
    ];
    return edges.some((edge) => segmentsCross(segment, edge));
}

function circleTouchesRect(cx: number, cy: number, radius: number, rect: RunwayChartRect): boolean {
    const x = Math.max(rect.left, Math.min(cx, rect.left + rect.width));
    const y = Math.max(rect.top, Math.min(cy, rect.top + rect.height));
    const dx = cx - x;
    const dy = cy - y;
    return dx * dx + dy * dy <= radius * radius;
}

function axisCandidateIndices(dayCount: number): number[] {
    if (dayCount <= 0) {
        return [];
    }
    const step = Math.max(1, Math.ceil((dayCount - 1) / 7));
    const indices: number[] = [];
    // Even steps back from the last day, so only the gap after the first one can differ.
    for (let index = dayCount - 1; index > 0; index -= step) {
        indices.unshift(index);
    }
    return [0, ...indices];
}

function placeGridLabel(
    gridY: number,
    label: string,
    width: number,
    fontScale: number,
    plotLeft: number,
    placedRects: readonly RunwayChartRect[],
    lineSegments: readonly Segment[],
    dots: readonly RunwayChartDot[],
    dotRadius: number
): RunwayChartRect | null {
    const size = labelSize(label, fontScale);
    const candidate = {
        height: size.height,
        left: plotLeft + 2,
        top: Math.round(gridY - size.height - 3),
        width: size.width,
    };
    const blocked =
        candidate.top < 0 ||
        candidate.left + candidate.width > width ||
        placedRects.some((other) => rectsOverlap(candidate, other, 3)) ||
        lineSegments.some((segment) => segmentCrossesRect(segment, candidate)) ||
        dots.some((dot) => circleTouchesRect(dot.x, dot.y, dotRadius + 1, candidate));
    return blocked ? null : candidate;
}

export function buildRunwayChartGeometry({
    labels,
    height = RUNWAY_CHART_HEIGHT,
    month,
    width,
    fontScale = 1,
    zone,
}: {
    fontScale?: number;
    height?: number;
    labels: RunwayChartLabels;
    month: RunwayMonth;
    width: number;
    zone: LedgerZone;
}): RunwayChartGeometry {
    const days = buildRunwayDays(month, zone);
    const sample = labelSize("Mg", fontScale);
    const padTop = Math.ceil(sample.height + 12);
    const padBottom = Math.ceil(sample.height + 16);
    const plot = {
        bottom: height - padBottom,
        left: PLOT_INSET,
        right: Math.max(PLOT_INSET + 1, width - PLOT_INSET),
        top: padTop,
    };
    const plotWidth = plot.right - plot.left;
    const plotHeight = plot.bottom - plot.top;
    const values = [0, month.opening, month.low.balance, ...days.map((day) => day.close)];
    const [axisMin, axisMax] = roundAxisDomain(values, GRID_TICKS);
    const span = Math.max(1, axisMax - axisMin);
    const y = (value: number) =>
        plot.top + ((axisMax - Math.max(axisMin, Math.min(axisMax, value))) / span) * plotHeight;
    const x = (dayIndex: number) =>
        days.length <= 1
            ? plot.left + plotWidth / 2
            : plot.left + (Math.max(0, Math.min(days.length - 1, dayIndex)) / (days.length - 1)) * plotWidth;

    const lineSegments: Segment[] = [];
    const lineParts: string[] = [];
    if (days.length > 0) {
        let previousY = y(month.opening);
        lineParts.push(`M ${x(0)} ${previousY}`);
        let previousX = x(0);
        for (const [index, day] of days.entries()) {
            const dayX = x(index);
            const closeY = y(day.close);
            if (index > 0) {
                lineSegments.push({ x1: previousX, x2: dayX, y1: previousY, y2: previousY });
                lineParts.push(`L ${dayX} ${previousY}`);
                previousX = dayX;
            }
            lineSegments.push({ x1: dayX, x2: dayX, y1: previousY, y2: closeY });
            lineParts.push(`L ${dayX} ${closeY}`);
            previousY = closeY;
        }
    }
    const linePath = lineParts.join(" ");
    const lastX = days.length > 0 ? x(days.length - 1) : plot.left;
    const areaPath = linePath === "" ? "" : `${linePath} L ${lastX} ${y(0)} L ${plot.left} ${y(0)} Z`;

    const dots: RunwayChartDot[] = days.flatMap((day, dayIndex) =>
        day.dotKind === null ? [] : [{ dayIndex, kind: day.dotKind, x: x(dayIndex), y: y(day.close) }]
    );
    const dotRadius = DOT_STROKE / 2 + 2;

    const placedRects: RunwayChartRect[] = [];
    const fits = (rect: RunwayChartRect, avoidLine = true) => {
        if (!insideBounds(rect, width, height)) {
            return false;
        }
        if (placedRects.some((other) => rectsOverlap(rect, other, 4))) {
            return false;
        }
        if (avoidLine && lineSegments.some((segment) => segmentCrossesRect(segment, rect))) {
            return false;
        }
        if (dots.some((dot) => circleTouchesRect(dot.x, dot.y, dotRadius + 2, rect))) {
            return false;
        }
        return true;
    };

    const axis: RunwayAxisTick[] = [];
    const axisTop = height - sample.height - 2;
    for (const index of axisCandidateIndices(days.length)) {
        const day = days[index];
        if (day === undefined) {
            continue;
        }
        const label = labels.axis(day.date, index === 0);
        const size = labelSize(label, fontScale);
        const rawLeft = index === 0 ? 0 : x(index) - size.width / 2;
        const left = Math.max(0, Math.min(width - size.width, rawLeft));
        const rect = { height: size.height, left, top: axisTop, width: size.width };
        if (!insideBounds(rect, width, height) || placedRects.some((other) => rectsOverlap(rect, other, 6))) {
            continue;
        }
        placedRects.push(rect);
        axis.push({ ...rect, key: `${day.dayOfMonth}:${index}`, label });
    }

    const lowDayIndex = Math.max(
        0,
        days.findIndex((day) => day.date.getTime() === zonedCalendar(zone).startOfDay(month.low.date).getTime())
    );
    const low = { dayIndex: lowDayIndex, x: x(lowDayIndex), y: y(month.low.balance) };

    const grid: RunwayGridLine[] = [];
    const step = (axisMax - axisMin) / GRID_TICKS;
    for (let tick = 0; tick <= GRID_TICKS; tick += 1) {
        const value = axisMin + tick * step;
        grid.push({ label: labels.grid(value, step), labelRect: null, value, y: y(value) });
    }

    const placedLabels: RunwayChartLabel[] = [];
    const place = (id: RunwayChartLabel["id"], text: string, left: number, labelTop: number) => {
        const size = labelSize(text, fontScale);
        const rect = { height: size.height, left: Math.round(left), top: Math.round(labelTop), width: size.width };
        if (!fits(rect)) {
            return false;
        }
        placedRects.push(rect);
        placedLabels.push({ ...rect, id, text });
        return true;
    };

    const lowText = labels.low(month.low.balance);
    const lowSize = labelSize(lowText, fontScale);
    const lowLeft = Math.max(0, Math.min(width - lowSize.width, low.x - lowSize.width / 2));
    if (!place("low", lowText, lowLeft, low.y + DOT_RADIUS + LABEL_GAP)) {
        place("low", lowText, lowLeft, low.y - DOT_RADIUS - LABEL_GAP - lowSize.height);
    }

    let largestOutflow: RunwayRow | null = null;
    for (const row of month.rows) {
        if (row.amount < 0 && (largestOutflow === null || row.amount < largestOutflow.amount)) {
            largestOutflow = row;
        }
    }
    const outflowText = largestOutflow === null ? "" : labels.outflow(largestOutflow);
    if (largestOutflow !== null && outflowText !== "") {
        const outflowDayIndex = days.findIndex(
            (day) => day.date.getTime() === zonedCalendar(zone).startOfDay(largestOutflow.date).getTime()
        );
        if (outflowDayIndex !== -1) {
            const outflowDot = dots.find((dot) => dot.dayIndex === outflowDayIndex);
            const dotX = x(outflowDayIndex);
            const dotY = outflowDot?.y ?? y(days[outflowDayIndex]?.close ?? month.closing);
            const size = labelSize(outflowText, fontScale);
            const beside: { left: number; top: number }[] = [
                { left: dotX + DOT_RADIUS + LABEL_GAP, top: dotY - size.height - 10 },
                { left: dotX - DOT_RADIUS - LABEL_GAP - size.width, top: dotY - size.height - 10 },
                { left: dotX + DOT_RADIUS + LABEL_GAP, top: dotY + 10 },
                { left: dotX - DOT_RADIUS - LABEL_GAP - size.width, top: dotY + 10 },
            ];
            for (const candidate of beside) {
                if (place("outflow", outflowText, candidate.left, candidate.top)) {
                    break;
                }
            }
        }
    }

    for (const [dayIndex, day] of days.entries()) {
        if (day.income <= 0) {
            continue;
        }
        const text = labels.payday(day.income);
        const size = labelSize(text, fontScale);
        const dotY = y(day.close);
        const left = Math.max(0, Math.min(width - size.width, x(dayIndex) - size.width / 2));
        place("payday", text, left, dotY - DOT_RADIUS - LABEL_GAP - size.height);
    }

    for (const line of grid) {
        const labelRect = placeGridLabel(
            line.y,
            line.label,
            width,
            fontScale,
            plot.left,
            placedRects,
            lineSegments,
            dots,
            dotRadius
        );
        if (labelRect) {
            line.labelRect = labelRect;
            placedRects.push(labelRect);
        }
    }

    return {
        areaPath,
        axis,
        days,
        dots,
        grid,
        height,
        labels: placedLabels,
        linePath,
        low,
        plot: { ...plot, x, y, zeroY: y(0) },
        width,
    };
}
