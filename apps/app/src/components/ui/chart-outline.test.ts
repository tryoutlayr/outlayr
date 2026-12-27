import { expect, it } from "vite-plus/test";

import { heightAt, outlineOf, stretchesOf, travelBetween } from "./chart-outline";

const pointsOf = (outline: ReturnType<typeof outlineOf>, values: Record<string, number>) =>
    outlineOf(outline.gaps.map((gap, index) => gap + (values[index] ?? "")).join("")).points;

it("starts a longer month on the line of the shorter one, so the period change does not jump", () => {
    const short = outlineOf("M0 100L50 40L100 40");
    const long = outlineOf("M0 10H25V20H50V30H75V60H100V90");
    const start = travelBetween(short, long);
    expect(start && pointsOf(long, start)).toEqual([
        { x: 0, y: 100 },
        { x: 25, y: 100 },
        { x: 25, y: 70 },
        { x: 50, y: 70 },
        { x: 50, y: 40 },
        { x: 75, y: 40 },
        { x: 75, y: 40 },
        { x: 100, y: 40 },
        { x: 100, y: 40 },
    ]);
});

it("refuses a trip between a whole line and one with a gap", () => {
    expect(travelBetween(outlineOf("M0 1L9 5"), outlineOf("M0 1L3 2M6 2L9 5"))).toBeNull();
});

it("keeps the marker on a curve and off a missing stretch", () => {
    // The handles sit at thirds, as d3 draws a monotone curve. Halfway is (0 + 3 * 0 + 3 * 80 + 80) / 8.
    const line = stretchesOf("M0,0C10,0,20,80,30,80M60,20L90,50");
    expect([0, 15, 30, 45, 75].map((x) => heightAt(line, x))).toEqual([0, 40, 80, null, 35]);
});
