import { View } from "react-native";

import { withAlpha } from "@/theme/shade";
import type { ThemePreference } from "@/theme/theme-preference";

interface Page {
    ground: string;
    ink: string;
}

const DARK = { ground: "#17150f", ink: "#f2efe8" } as const;
const LIGHT = { ground: "#f2f0ea", ink: "#17150f" } as const;

const PAGES = {
    dark: { from: DARK, to: DARK },
    light: { from: LIGHT, to: LIGHT },
    system: { from: LIGHT, to: DARK },
} as const satisfies Record<ThemePreference, { from: Page; to: Page }>;

const HEIGHT = 54;
const INSET = 8;
const BLOCK_TOP = 21;
const BLOCK_HEIGHT = 22;

/** CSS turns a corner-to-corner gradient so its middle runs through the other two corners at any width. */
const split = (from: string, to: string) => ({
    experimental_backgroundImage: `linear-gradient(to bottom right, ${from} 49.8%, ${to} 50.2%)`,
});

const block = (ink: string) => withAlpha(ink, 0.16);

/** A page in miniature. `system` is light above its diagonal and dark below it. */
export function ThemePreview({ preference }: { preference: ThemePreference }) {
    const { from, to } = PAGES[preference];
    return (
        <View className="overflow-hidden rounded-xl" style={[{ height: HEIGHT }, split(from.ground, to.ground)]}>
            <View
                className="absolute h-[7px] w-[46%] rounded-full"
                style={{ backgroundColor: from.ink, left: INSET, top: INSET }}
            />
            <View
                className="absolute overflow-hidden rounded-md"
                style={{ height: BLOCK_HEIGHT, left: INSET, right: INSET, top: BLOCK_TOP }}
            >
                {/* As large as the page behind it, so both diagonals are one line. */}
                <View
                    className="absolute"
                    style={[
                        { height: HEIGHT, left: -INSET, right: -INSET, top: -BLOCK_TOP },
                        split(block(from.ink), block(to.ink)),
                    ]}
                />
            </View>
        </View>
    );
}
