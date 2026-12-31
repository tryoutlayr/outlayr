/** Free edge around the bars and their labels. */
const INSET = 4;
const LABEL_GAP = 4;
/** What part of its place a bar fills. */
const FILL = 0.8;
const TICKS = 3;
const CORNER = 4;
const TIP_GAP = 10;
const TIP_EDGE = 8;

export interface Box {
    height: number;
    width: number;
}

interface Spot {
    x: number;
    y: number;
}

/** How far the drawn label glyphs reach from the points they hang on. */
export interface LabelInk {
    /** Above the middle of the highest amount. */
    above: number;
    /** Below the line the bar labels stand on. */
    below: number;
    /** Left of where the amounts end, the widest one. */
    left: number;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));
const rounded = (value: number) => Math.round(value * 100) / 100;

/** The round amount (1, 2 or 5 times a power of ten) that comes nearest to `ceiling / TICKS`. */
function tickStep(ceiling: number) {
    const target = ceiling / TICKS;
    const decade = 10 ** Math.floor(Math.log10(target));
    const lead = target / decade;
    if (lead >= Math.sqrt(50)) {
        return 10 * decade;
    }
    if (lead >= Math.sqrt(10)) {
        return 5 * decade;
    }
    return lead >= Math.sqrt(2) ? 2 * decade : decade;
}

/** The amounts named beside the bars: from zero, in round steps, up to the first one no bar passes. */
export function barTicks(amounts: readonly number[]) {
    // Nothing spent in any month still gets a scale, and a baseline at its foot.
    let ceiling = Math.max(0, ...amounts) || 1;
    let step = tickStep(ceiling);
    let count = Math.ceil(ceiling / step);
    // Rounding the ceiling up can make the next round step fit better, so ask again until it holds.
    for (let last = 0; last !== step;) {
        last = step;
        ceiling = count * step;
        step = tickStep(ceiling);
        if (step !== last) {
            count = Math.ceil(ceiling / step);
        }
    }
    return Array.from({ length: count + 1 }, (_, index) => index * step);
}

export const labelSize = (box: Box) => (box.width < 360 ? 10 : 11);

/** Where everything sits in `box`. Amounts are never below zero: a ledger row is stored without a sign. */
export function barGeometry({
    amounts,
    box,
    ink,
    ticks,
}: {
    amounts: readonly number[];
    box: Box;
    ink: LabelInk;
    ticks: readonly number[];
}) {
    const drop = LABEL_GAP + labelSize(box) * 0.8;
    const left = INSET + ink.left + LABEL_GAP;
    const top = Math.max(INSET, ink.above + INSET);
    const width = Math.max(1, box.width - left - INSET);
    const baseline = Math.max(top + 1, box.height - drop - ink.below - INSET);
    const height = baseline - top;
    const ceiling = ticks.at(-1) ?? 1;
    const place = width / Math.max(1, amounts.length);
    const yOf = (amount: number) => rounded(baseline - (amount / ceiling) * height);
    return {
        bars: amounts.map((amount, index) => ({
            center: rounded(left + place * (index + 0.5)),
            left: rounded(left + place * (index + (1 - FILL) / 2)),
            top: yOf(amount),
        })),
        barWidth: rounded(place * FILL),
        baseline: rounded(baseline),
        height: rounded(height),
        labelY: rounded(baseline + drop),
        /** The bar nearest to `x`, however far it is. */
        slotAt: (x: number) => clamp(Math.floor((x - left) / place), 0, amounts.length - 1),
        ticks: ticks.map((amount) => ({ amount, y: yOf(amount) })),
        tickX: rounded(left - LABEL_GAP),
    };
}

/** A bar `height` tall from its top edge down, of which `shown` stands above the baseline. Rounded at the top only. */
export function barPath(left: number, width: number, height: number, shown: number) {
    // A round corner taller than the bar would leave it narrower at its foot.
    const corner = rounded(Math.min(CORNER, width / 2, shown));
    const right = rounded(left + width);
    return [
        `M${rounded(left + corner)},0H${rounded(right - corner)}A${corner},${corner} 0 0 1 ${right},${corner}`,
        `V${height}H${left}V${corner}A${corner},${corner} 0 0 1 ${rounded(left + corner)},0Z`,
    ].join("");
}

const SIDES = [
    { side: "top", x: 0, y: -1 },
    { side: "bottom", x: 0, y: 1 },
    { side: "right", x: 1, y: 0 },
    { side: "left", x: -1, y: 0 },
] as const;

/** Beside `anchor`, on the first side with room for `tip` inside `box`, or the one it overruns the least. */
export function placeTip(anchor: Spot, tip: Box, box: Box) {
    const low = TIP_EDGE;
    const right = box.width - TIP_EDGE - tip.width;
    const bottom = box.height - TIP_EDGE - tip.height;
    const over = (value: number, high: number) => Math.max(0, low - value) + Math.max(0, value - high);
    const spots = SIDES.map(({ side, x: across, y: down }) => {
        const x = anchor.x + ((across - 1) * tip.width) / 2 + across * TIP_GAP;
        const y = anchor.y + ((down - 1) * tip.height) / 2 + down * TIP_GAP;
        return { over: over(x, right) + over(y, bottom), side, x, y };
    });
    const best = spots.reduce((least, spot) => (spot.over < least.over ? spot : least));
    return {
        side: best.side,
        x: clamp(best.x, low, Math.max(low, right)),
        y: clamp(best.y, low, Math.max(low, bottom)),
    };
}
