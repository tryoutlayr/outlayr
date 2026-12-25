export const MARGIN = { bottom: 28, left: 2, right: 104, top: 30 };
export const X_AXIS_HEIGHT = 30;

export interface CurvePoint {
    x: number;
    y: number;
}

export interface PaceGeometry {
    height: number;
    nearestIndex: (x: number) => number;
    plot: { height: number; width: number; x: number; y: number };
    width: number;
    xAt: (index: number) => number | undefined;
    xOf: (day: string) => number | undefined;
    yOf: (value: number) => number | undefined;
}

const signOf = (value: number) => (value < 0 ? -1 : 1);

function slopeDenominator(h: number, other: number) {
    if (h === 0) {
        return other < 0 ? -0 : 0;
    }
    return h;
}

function slope3(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) {
    const h0 = x1 - x0;
    const h1 = x2 - x1;
    const s0 = (y1 - y0) / slopeDenominator(h0, h1);
    const s1 = (y2 - y1) / slopeDenominator(h1, h0);
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    return (signOf(s0) + signOf(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
}

function slope2(x0: number, y0: number, x1: number, y1: number, tangent: number) {
    const h = x1 - x0;
    if (h === 0) {
        return tangent;
    }
    return ((3 * (y1 - y0)) / h - tangent) / 2;
}

export function monotonePath(points: readonly CurvePoint[]): string {
    if (points.length === 0) {
        return "";
    }
    let path = "";
    let count = 0;
    let x0 = Number.NaN;
    let y0 = Number.NaN;
    let x1 = Number.NaN;
    let y1 = Number.NaN;
    let t0 = Number.NaN;
    const bezier = (start: number, end: number) => {
        const dx = (x1 - x0) / 3;
        path += `C${x0 + dx},${y0 + dx * start},${x1 - dx},${y1 - dx * end},${x1},${y1}`;
    };
    for (const { x, y } of points) {
        if (x === x1 && y === y1) {
            continue;
        }
        let t1 = Number.NaN;
        if (count === 0) {
            count = 1;
            path += `M${x},${y}`;
        } else if (count === 1) {
            count = 2;
        } else if (count === 2) {
            count = 3;
            t1 = slope3(x0, y0, x1, y1, x, y);
            bezier(slope2(x0, y0, x1, y1, t1), t1);
        } else {
            t1 = slope3(x0, y0, x1, y1, x, y);
            bezier(t0, t1);
        }
        x0 = x1;
        y0 = y1;
        x1 = x;
        y1 = y;
        t0 = t1;
    }
    if (count === 2) {
        path += `L${x1},${y1}`;
    } else if (count === 3) {
        bezier(t0, slope2(x0, y0, x1, y1, t0));
    } else if (count === 1) {
        path += "Z";
    }
    return path;
}

export function nearestDayIndex(positions: readonly number[], x: number): number {
    const last = positions.length - 1;
    if (last <= 0) {
        return 0;
    }
    for (let index = 0; index <= last; index += 1) {
        const current = positions[index];
        if (current === undefined) {
            continue;
        }
        const previous = positions[index - 1];
        const next = positions[index + 1];
        const middle = (current + (previous ?? next ?? current)) / 2;
        const upper = (current + (next ?? previous ?? current)) / 2;
        if (index === 0) {
            if (next !== undefined && x <= middle) {
                return 0;
            }
        } else if (index === last) {
            if (previous !== undefined && x > middle) {
                return last;
            }
        } else if (previous !== undefined && next !== undefined && x > middle && x <= upper) {
            return index;
        }
    }
    return last;
}

export function paceGeometry(days: readonly string[], width: number, height: number, ceiling: number): PaceGeometry {
    const plot = {
        x: MARGIN.left,
        y: MARGIN.top,
        width: Math.max(0, width - MARGIN.left - MARGIN.right),
        height: Math.max(0, height - MARGIN.top - MARGIN.bottom - X_AXIS_HEIGHT),
    };
    const count = days.length;
    const step = plot.width / Math.max(1, count - 1);
    const start = plot.x + (plot.width - step * (count - 1)) * 0.5;
    const positions = Array.from({ length: count }, (_, index) => start + step * index);
    const dayIndex = new Map(days.map((day, index) => [day, index]));
    const bottom = plot.y + plot.height;
    const yOf = (value: number) => {
        if (!Number.isFinite(value) || !Number.isFinite(ceiling) || ceiling <= 0) {
            return undefined;
        }
        const t = value / ceiling;
        return bottom * (1 - t) + plot.y * t;
    };
    return {
        height,
        nearestIndex: (x) => nearestDayIndex(positions, x),
        plot,
        width,
        xAt: (index) => positions[index],
        xOf: (day) => {
            const index = dayIndex.get(day);
            return index === undefined ? undefined : positions[index];
        },
        yOf,
    };
}
