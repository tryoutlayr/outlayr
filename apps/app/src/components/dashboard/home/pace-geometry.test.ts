import { expect, it } from "vite-plus/test";

import { monotoneCurve, paceGeometry } from "./pace-geometry";

it("draws the same monotone curve as d3-shape for an uneven series", () => {
    const { path } = monotoneCurve([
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

it("matches d3-shape on the slopes of a steadily rising total", () => {
    const { path } = monotoneCurve([
        { x: 0, y: 100 },
        { x: 10, y: 90 },
        { x: 30, y: 60 },
        { x: 45, y: 50 },
        { x: 80, y: 5 },
    ]);
    expect(path).toBe(
        "M0,100C3.3333333333333335,96.94444444444444,6.666666666666666,93.88888888888889,10,90C16.666666666666668,82.22222222222223,23.333333333333332,66.82539682539682,30,60C35,54.88095238095238,40,54.26190476190476,45,50C56.666666666666664,40.05555555555556,68.33333333333333,22.527777777777775,80,5"
    );
});

it("keeps flat and short series finite", () => {
    const { path: flat } = monotoneCurve([
        { x: 0, y: 5 },
        { x: 10, y: 5 },
        { x: 20, y: 5 },
    ]);
    expect(flat).toBe(
        "M0,5C3.3333333333333335,5,6.666666666666666,5,10,5C13.333333333333334,5,16.666666666666668,5,20,5"
    );
    expect(monotoneCurve([]).path).toBe("");
    expect(monotoneCurve([{ x: 0, y: 0 }]).path).toBe("M0,0Z");
    expect(
        monotoneCurve([
            { x: 0, y: 0 },
            { x: 10, y: 5 },
        ]).path
    ).toBe("M0,0L10,5");
});

it("finds the nearest day at both plot edges", () => {
    const geometry = paceGeometry(["a", "b", "c", "d"], 400, 230, 100);
    expect(geometry.nearestIndex(geometry.plot.x)).toBe(0);
    expect(geometry.nearestIndex(geometry.plot.x + geometry.plot.width)).toBe(3);
});

it("keeps the lens on a steep rise between two flat stretches", () => {
    const { yAt } = monotoneCurve([
        { x: 0, y: 100 },
        { x: 12, y: 100 },
        { x: 32, y: 20 },
        { x: 40, y: 20 },
    ]);
    expect(yAt(17)).toBeCloseTo(87.5);
    expect(yAt(27)).toBeCloseTo(32.5);
    expect(yAt(32)).toBe(20);
    expect(yAt(37)).toBe(20);
});

it("holds the endpoints when a scrub goes past a short series", () => {
    const start = { x: 10, y: 80 };
    const { yAt } = monotoneCurve([start, { x: 30, y: 20 }]);
    expect(yAt(0)).toBe(80);
    expect(yAt(20)).toBe(50);
    expect(yAt(40)).toBe(20);
    expect(monotoneCurve([start]).yAt(0)).toBe(80);
    expect(monotoneCurve([]).yAt(0)).toBeUndefined();
});
