import { expect, it } from "vite-plus/test";

import { monotonePath, paceGeometry } from "./pace-geometry";

it("draws the same monotone curve as d3-shape for an uneven series", () => {
    const path = monotonePath([
        { x: 0, y: 10 },
        { x: 12, y: 10 },
        { x: 30, y: 40 },
        { x: 55, y: 25 },
        { x: 90, y: 70 },
        { x: 120, y: 70 },
    ]);
    expect(path).toBe(
        "M0,10C4,10,8,10,12,10C18,10,24,40,30,40C38.333333333333336,40,46.666666666666664,25,55,25C66.66666666666667,25,78.33333333333333,70,90,70C100,70,110,70,120,70"
    );
});

it("keeps flat and short series finite", () => {
    const flat = monotonePath([
        { x: 0, y: 5 },
        { x: 10, y: 5 },
        { x: 20, y: 5 },
    ]);
    expect(flat).toBe(
        "M0,5C3.3333333333333335,5,6.666666666666666,5,10,5C13.333333333333334,5,16.666666666666668,5,20,5"
    );
    expect(monotonePath([])).toBe("");
    expect(monotonePath([{ x: 0, y: 0 }])).toBe("M0,0Z");
    expect(
        monotonePath([
            { x: 0, y: 0 },
            { x: 10, y: 5 },
        ])
    ).toBe("M0,0L10,5");
    for (const path of [
        flat,
        monotonePath([]),
        monotonePath([{ x: 0, y: 0 }]),
        monotonePath([
            { x: 0, y: 0 },
            { x: 10, y: 5 },
        ]),
    ]) {
        expect(path).not.toContain("NaN");
    }
});

it("finds the nearest day at both plot edges", () => {
    const geometry = paceGeometry(["a", "b", "c", "d"], 400, 230, 100);
    expect(geometry.nearestIndex(geometry.plot.x)).toBe(0);
    expect(geometry.nearestIndex(geometry.plot.x + geometry.plot.width)).toBe(3);
});
