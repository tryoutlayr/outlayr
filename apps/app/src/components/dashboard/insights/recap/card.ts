export const CARD_SIZES = {
    "4:5": [1080, 1350],
    "1:1": [1080, 1080],
    "9:16": [1080, 1920],
} as const;

export type CardSize = keyof typeof CARD_SIZES;

export interface CardCategory {
    amount: string | null;
    color: string | null;
    name: string;
    percent: string;
}

export interface CardDay {
    color: string | null;
    spent: number;
}

export interface CardTick {
    index: number;
    label: string;
}

export interface CardInput {
    categories: CardCategory[];
    daily: CardDay[];
    headline: string;
    monthLabel: string;
    ticks: CardTick[];
    total: string | null;
}

const TOKENS = {
    background: "--color-app-group",
    border: "--color-app-rule",
    foreground: "--color-app-ink",
    muted: "--color-app-muted",
    tint: "--color-app-tint",
} as const;

type Palette = Record<keyof typeof TOKENS, string>;

// A canvas cannot read var(), so each token is resolved to a computed colour under the shell's theme.
function paletteOf(host: Element): Palette {
    const probe = document.createElement("span");
    host.append(probe);
    const resolve = (token: string) => {
        probe.style.color = `var(${token})`;
        return getComputedStyle(probe).color;
    };
    const palette: Palette = {
        background: resolve(TOKENS.background),
        border: resolve(TOKENS.border),
        foreground: resolve(TOKENS.foreground),
        muted: resolve(TOKENS.muted),
        tint: resolve(TOKENS.tint),
    };
    probe.remove();
    return palette;
}

const PAD = 72;
const RADIUS = 56;
const HEADLINE_SIZE = 96;
const HEADLINE_LEADING = 108;
const LEGEND_FONT = 56;
const AXIS_FONT = 52;
const LEGEND_MARKER = 16;
const LOGO_SIZE = 64;
const SANS = "Geist, ui-sans-serif, system-ui, sans-serif";
const MONO = '"Geist Mono", ui-monospace, monospace';

function wrap(context: CanvasRenderingContext2D, text: string, width: number) {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
        const next = line === "" ? word : `${line} ${word}`;
        if (line !== "" && context.measureText(next).width > width) {
            lines.push(line);
            line = word;
        } else {
            line = next;
        }
    }
    return line === "" ? lines : [...lines, line];
}

/** Shortens text with an ellipsis until it fits, so a long name never runs under its figure. */
function clip(context: CanvasRenderingContext2D, text: string, width: number) {
    if (context.measureText(text).width <= width) {
        return text;
    }
    const letters = [...text];
    while (letters.length > 1 && context.measureText(`${letters.join("").trimEnd()}…`).width > width) {
        letters.pop();
    }
    return `${letters.join("").trimEnd()}…`;
}

function loadImage(source: string) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.addEventListener("load", () => resolve(image));
        image.addEventListener("error", () => reject(new Error("The logo did not load")));
        image.src = source;
    });
}

function barPath(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number
) {
    const r = Math.min(radius, width / 2, height);
    context.beginPath();
    context.moveTo(x, y + height);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.lineTo(x + width - r, y);
    context.quadraticCurveTo(x + width, y, x + width, y + r);
    context.lineTo(x + width, y + height);
    context.closePath();
}

function barGeometry(count: number, contentWidth: number) {
    const gap = count > 1 ? Math.min(12, Math.max(4, contentWidth * 0.008)) : 0;
    const barWidth = count > 0 ? (contentWidth - gap * (count - 1)) / count : 0;
    return { barWidth, gap };
}

function drawBars(
    context: CanvasRenderingContext2D,
    daily: readonly CardDay[],
    options: { border: string; bottom: number; muted: string; top: number; width: number }
) {
    const { bottom, muted, top, width } = options;
    const contentWidth = width - PAD * 2;
    const count = daily.length;
    const max = Math.max(...daily.map((day) => day.spent), 0);
    context.strokeStyle = options.border;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(PAD, bottom + 1);
    context.lineTo(width - PAD, bottom + 1);
    context.stroke();
    if (count === 0 || max <= 0) {
        return;
    }
    const { barWidth, gap } = barGeometry(count, contentWidth);
    if (barWidth <= 0) {
        return;
    }
    const height = bottom - top;
    for (const [index, day] of daily.entries()) {
        if (day.spent <= 0) {
            continue;
        }
        const barHeight = (day.spent / max) * height;
        const x = PAD + index * (barWidth + gap);
        context.fillStyle = day.color ?? muted;
        barPath(context, x, bottom - barHeight, barWidth, barHeight, 6);
        context.fill();
    }
}

function drawTicks(
    context: CanvasRenderingContext2D,
    ticks: readonly CardTick[],
    options: { baseline: number; color: string; count: number; width: number }
) {
    const { baseline, color, count, width } = options;
    if (ticks.length === 0 || count <= 0) {
        return;
    }
    const contentWidth = width - PAD * 2;
    const { barWidth, gap } = barGeometry(count, contentWidth);
    context.fillStyle = color;
    context.font = `500 ${AXIS_FONT}px ${SANS}`;
    for (const tick of ticks) {
        if (tick.index < 0 || tick.index >= count) {
            continue;
        }
        let x = PAD;
        let align: CanvasTextAlign = "left";
        if (tick.index === 0) {
            x = PAD;
            align = "left";
        } else if (tick.index === count - 1) {
            x = width - PAD;
            align = "right";
        } else {
            x = PAD + tick.index * (barWidth + gap) + barWidth / 2;
            align = "center";
        }
        context.textAlign = align;
        context.fillText(tick.label, x, baseline);
    }
    context.textAlign = "left";
}

function drawLegend(
    context: CanvasRenderingContext2D,
    categories: readonly CardCategory[],
    options: { baseline: number; foreground: string; muted: string; width: number }
) {
    const { baseline, foreground, muted, width } = options;
    const shown = categories.slice(0, 2);
    if (shown.length === 0) {
        return;
    }
    const contentWidth = width - PAD * 2;
    const gap = 36;
    const columnWidth = (contentWidth - gap * (shown.length - 1)) / shown.length;
    context.textAlign = "left";
    for (const [index, category] of shown.entries()) {
        const x = PAD + index * (columnWidth + gap);
        context.fillStyle = category.color ?? muted;
        context.beginPath();
        context.arc(x + LEGEND_MARKER, baseline - 18, LEGEND_MARKER, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = foreground;
        context.font = `500 ${LEGEND_FONT}px ${SANS}`;
        const figure = category.amount ?? category.percent;
        const text = clip(context, `${category.name} ${figure}`, columnWidth - LEGEND_MARKER * 2 - 12);
        context.fillText(text, x + LEGEND_MARKER * 2 + 12, baseline);
    }
}

/** The recap as a PNG: the month, one headline, daily bars and the top categories, with amounts hidden by default. */
export async function renderCard(input: CardInput, size: CardSize, logo: string | null): Promise<Blob> {
    const [width, height] = CARD_SIZES[size];
    const palette = paletteOf(document.querySelector(".app-shell") ?? document.body);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("A canvas is not available here");
    }
    await document.fonts.ready;
    context.fillStyle = palette.background;
    context.beginPath();
    context.roundRect(0, 0, width, height, RADIUS);
    context.fill();
    context.strokeStyle = palette.border;
    context.lineWidth = 2;
    context.stroke();

    context.textBaseline = "alphabetic";
    context.textAlign = "left";
    context.fillStyle = palette.foreground;
    context.font = `500 42px ${SANS}`;
    context.fillText(input.monthLabel, PAD, PAD + 40);
    if (logo !== null) {
        const mark = await loadImage(logoSource(logo, palette.tint));
        context.drawImage(mark, width - PAD - LOGO_SIZE, PAD - 6, LOGO_SIZE, LOGO_SIZE);
    }

    context.font = `600 ${HEADLINE_SIZE}px ${SANS}`;
    const headline = wrap(context, input.headline, width - PAD * 2);
    let baseline = PAD + 150 + HEADLINE_SIZE;
    for (const line of headline) {
        context.fillText(line, PAD, baseline);
        baseline += HEADLINE_LEADING;
    }
    const lastBaseline = baseline - HEADLINE_LEADING;
    let chartTop = lastBaseline + 70;
    if (input.total !== null) {
        const totalBaseline = lastBaseline + 96;
        context.fillStyle = palette.foreground;
        context.font = `600 56px ${MONO}`;
        context.fillText(input.total, PAD, totalBaseline);
        chartTop = totalBaseline + 44;
    }
    const hasLegend = input.categories.length > 0;
    const hasTicks = input.ticks.length > 0;
    const legendBaseline = height - PAD - 8;
    const tickBaseline = height - PAD - (hasLegend ? 92 : 4);
    const chartBottom = tickBaseline - (hasTicks ? 68 : 16);
    const chartHeight = Math.max(chartBottom - chartTop, 60);
    const top = Math.max(PAD, chartBottom - chartHeight);
    drawBars(context, input.daily, { border: palette.border, bottom: chartBottom, muted: palette.muted, top, width });
    if (hasTicks) {
        drawTicks(context, input.ticks, {
            baseline: tickBaseline,
            color: palette.muted,
            count: input.daily.length,
            width,
        });
    }
    if (hasLegend) {
        drawLegend(context, input.categories, {
            baseline: legendBaseline,
            foreground: palette.foreground,
            muted: palette.muted,
            width,
        });
    }

    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The card could not be made"))), "image/png");
    });
}

function logoSource(markup: string, tint: string) {
    const tinted = markup.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"').replaceAll("currentColor", tint);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tinted)}`;
}
