import { FontWeight, ImageFormat, Skia } from "@shopify/react-native-skia";
import * as Effect from "effect/Effect";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import type { calculatorCardLayout } from "@/domain/calculator-card";
import { CARD_INK, CARD_MUTED, CARD_PAPER } from "@/domain/day-card";
import { newId } from "@/domain/ids";

import { shareFile } from "./data-transfer";

const WIDTH = 360;
const PADDING = 24;
const SCALE = 3;

type Layout = ReturnType<typeof calculatorCardLayout>;

function render({ texts }: Layout) {
    let y = PADDING;
    // Shape names with system fallback and measure the wrapped lines before allocating the image.
    const rows = texts.map(({ text, size, bold, gap }) => {
        const paragraph = Skia.ParagraphBuilder.Make()
            .pushStyle({
                color: Skia.Color(bold ? CARD_INK : CARD_MUTED),
                fontFamilies: ["System", "sans-serif"],
                fontSize: size,
                fontStyle: { weight: bold ? FontWeight.SemiBold : FontWeight.Normal },
            })
            .addText(text)
            .build();
        paragraph.layout(WIDTH - 2 * PADDING);
        const top = y + gap;
        y = top + paragraph.getHeight();
        return { paragraph, top };
    });
    const height = Math.ceil((y + PADDING) * SCALE);
    if (height > 8192) {
        return null;
    }
    const surface = Skia.Surface.MakeOffscreen(WIDTH * SCALE, height);
    if (!surface) {
        return null;
    }
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color(CARD_PAPER));
    canvas.scale(SCALE, SCALE);
    for (const { paragraph, top } of rows) {
        paragraph.paint(canvas, PADDING, top);
    }
    surface.flush();
    return surface.makeImageSnapshot().encodeToBytes(ImageFormat.PNG);
}

const IMAGE_PREFIX = "outlayr-calculator-";
const HANDOFF_MS = 15 * 60 * 1000;

export function clearExpiredCalculatorImages() {
    const cutoff = Date.now() - HANDOFF_MS;
    try {
        for (const file of Paths.cache.list()) {
            if (
                file instanceof File &&
                file.name.startsWith(IMAGE_PREFIX) &&
                file.name.endsWith(".png") &&
                (file.modificationTime ?? Infinity) < cutoff
            ) {
                file.delete();
            }
        }
    } catch {
        // Cache eviction can race with cleanup.
    }
}

export async function shareImage(layout: Layout, title: string) {
    const name = `${IMAGE_PREFIX}${newId()}.png`;
    const bytes = render(layout);
    if (!bytes?.length) {
        throw new Error("Could not render the payment details");
    }
    let handedOff = false;
    try {
        await Effect.runPromise(shareFile(bytes, name, "image/png", title));
        handedOff = true;
    } finally {
        // Android can finish the chooser before the receiving app opens the URI.
        if (Platform.OS === "android" && handedOff) {
            setTimeout(clearExpiredCalculatorImages, HANDOFF_MS + 1000);
        } else {
            const file = new File(Paths.cache, name);
            if (file.exists) {
                file.delete();
            }
        }
    }
}
