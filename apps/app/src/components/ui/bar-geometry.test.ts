import { describe, expect, test } from "vite-plus/test";

import { barGeometry, barTicks, placeTip } from "./bar-geometry";

// What the chart measured for "$300.00" beside the bars and "Aug" to "Dec" under them, in a 1440px window.
const box = { height: 198.75, width: 477 };
const ink = { above: 6, below: 2, left: 43.86 };
const amounts = [204.64, 171.41, 201.44, 196.4, 279.73];

describe("bar ticks", () => {
    test("stop at the first round amount no bar passes", () => {
        // A ceiling under the tallest bar would draw it out of the chart and over the card's title.
        expect(barTicks(amounts)).toEqual([0, 100, 200, 300]);
        expect(barTicks([301])).toEqual([0, 100, 200, 300, 400]);
        expect(barTicks([300])).toEqual([0, 100, 200, 300]);
    });

    test("step again when rounding the ceiling up makes a bigger step fit", () => {
        // Asking once would leave steps of 200 up to 1,000, six labels in a chart with room for four.
        expect(barTicks([940])).toEqual([0, 500, 1000]);
    });

    test("give a scale to a category nothing was spent in", () => {
        // A ceiling of zero divides by zero, and every bar and label lands at NaN.
        expect(barTicks([0, 0, 0, 0, 0])).toEqual([0, 0.5, 1]);
    });
});

describe("bar geometry", () => {
    const at = (values: readonly number[], left = ink.left) =>
        barGeometry({ amounts: values, box, ink: { ...ink, left }, ticks: barTicks(values) });

    test("puts the bars where the category page has always had them", () => {
        // The one configuration the app draws, read off the chart this one replaced.
        const plot = at(amounts);
        expect(plot).toMatchObject({ barWidth: 67.38, baseline: 179.95, labelY: 192.75, tickX: 47.86 });
        expect(plot.bars[0]).toEqual({ center: 93.97, left: 60.28, top: 64.02 });
        expect(plot.bars[4]).toEqual({ center: 430.89, left: 397.19, top: 21.48 });
        expect(plot.ticks.map((tick) => tick.y)).toEqual([179.95, 123.3, 66.65, 10]);
    });

    test("gives the widest amount its room", () => {
        // A fixed margin cuts the first digits off bolivar and peso totals.
        const wide = at(amounts, 90);
        expect(wide.tickX - 90).toBe(4);
        expect(wide.bars[0]?.left).toBeGreaterThan(wide.tickX);
        expect((wide.bars[4]?.left ?? 0) + wide.barWidth).toBeLessThanOrEqual(box.width - 4);
    });

    test("stands empty months on the baseline and draws equal ones level", () => {
        // Measuring from the smallest amount instead of zero would draw equal months as no bars at all.
        expect(at([0, 0, 0, 0, 0]).bars.map((bar) => bar.top)).toEqual(Array.from({ length: 5 }, () => 179.95));
        expect(at([50, 50, 50, 50, 50]).bars.map((bar) => bar.top)).toEqual(Array.from({ length: 5 }, () => 38.32));
    });

    test("reads the nearest bar from anywhere, the margins included", () => {
        // An index past either end would read a month that is not there.
        const plot = at(amounts);
        expect([-20, 0, 136, 137, 477, 600].map(plot.slotAt)).toEqual([0, 0, 0, 1, 4, 4]);
    });
});

test("a reading stays inside the chart, over the bar when it fits", () => {
    // Placed only above, the tallest bar's reading would leave the card, and on a phone the outer bars' would too.
    const tip = { height: 50.77, width: 113.41 };
    expect(placeTip({ x: 178, y: 82.85 }, tip, box)).toMatchObject({ side: "top" });
    expect(placeTip({ x: 262, y: 65.83 }, tip, box)).toMatchObject({ side: "bottom" });
    expect(placeTip({ x: 430.89, y: 21.48 }, tip, box)).toMatchObject({ side: "left", y: 8 });
    const phone = { height: 144, width: 346 };
    const long = { height: 50.77, width: 280 };
    for (const x of [54, 112, 173, 234, 326]) {
        const place = placeTip({ x, y: 72 }, long, phone);
        expect(place.x).toBeGreaterThanOrEqual(8);
        expect(place.x + long.width).toBeLessThanOrEqual(phone.width - 8);
    }
});
