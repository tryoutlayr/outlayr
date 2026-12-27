const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/giu;

interface Point {
    x: number;
    y: number;
}

interface Outline {
    /** The text around the numbers: commands and separators. */
    gaps: string[];
    points: Point[];
    /** For each value, the x its height belongs to. Null marks a value that is itself an x. */
    stations: (number | null)[];
    values: number[];
}

/** Reads the absolute M, L, H, V and C commands that these charts draw. */
export function outlineOf(d: string): Outline {
    const gaps = d.split(NUMBER);
    const values = Array.from(d.matchAll(NUMBER), ([number]) => Number(number));
    const points: Point[] = [];
    const stations: (number | null)[] = [];
    let command = "";
    let turn = 0;
    let x = 0;
    let y = 0;
    for (const [index, value] of values.entries()) {
        const letter = gaps[index]?.match(/[A-Z]/gu)?.at(-1);
        if (letter !== undefined) {
            command = letter;
            turn = 0;
        }
        const isHeight = command === "V" || (command !== "H" && turn % 2 === 1);
        turn += 1;
        if (isHeight) {
            y = value;
        } else {
            x = value;
        }
        stations.push(isHeight ? x : null);
        if (isHeight || command === "H") {
            points.push({ x, y });
        }
    }
    return { gaps, points, stations, values };
}

export function heightOn(points: readonly Point[], x: number) {
    let [before] = points;
    for (const point of points) {
        if (point.x >= x) {
            const run = before ? point.x - before.x : 0;
            return before && run > 0 ? before.y + ((x - before.x) / run) * (point.y - before.y) : point.y;
        }
        before = point;
    }
    return before?.y ?? 0;
}

const isOneLine = ({ gaps }: Outline) => gaps.filter((gap) => gap.includes("M")).length === 1;

/**
 * Where each number of `to` starts so the first frame matches `from`. A month of 30 days and one of 31 still share
 * an axis, so the old line is read at the new line's stations. Null when a gap makes the two impossible to match.
 */
export function travelBetween(from: Outline, to: Outline): Record<string, number> | null {
    if (from.gaps.join("#") === to.gaps.join("#")) {
        return Object.fromEntries(from.values.entries());
    }
    const [fromStart, fromEnd] = [from.points[0], from.points.at(-1)];
    const [toStart, toEnd] = [to.points[0], to.points.at(-1)];
    if (!isOneLine(from) || !isOneLine(to) || !fromStart || !fromEnd || !toStart || !toEnd) {
        return null;
    }
    const run = toEnd.x - toStart.x;
    const across = (x: number) =>
        run === 0 ? fromStart.x : fromStart.x + ((x - toStart.x) / run) * (fromEnd.x - fromStart.x);
    return Object.fromEntries(
        to.values.map((value, index) => {
            const station = to.stations[index] ?? null;
            return [index, station === null ? across(value) : heightOn(from.points, across(station))];
        })
    );
}
