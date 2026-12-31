import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import type { DimensionValue } from "react-native";

import { Text } from "@/components/text";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

export interface LogoGridItem {
    id: string;
    label: string;
    /** A `LogoTile`, an `IconTile` at 40, or any 40pt tile. */
    logo: ReactNode;
    onPress: () => void;
}

export interface LogoGridProps {
    /** At most. A word too long for its column gets fewer, and one too long for three lists the items by line. */
    columns?: 3 | 4 | 5;
    items: readonly LogoGridItem[];
    /** `rail` is one row that scrolls sideways past the card's edge. The largest text sizes list either one by line. */
    layout?: "grid" | "rail";
}

/** `text-label` and `text-subtitle`. */
const LABEL_SIZE = 12;
const LINE_SIZE = 15;
const CELL_PADDING = 4;
const RAIL_CELL = 74;
/** The logo and the gap after it. */
const LINE_LOGO = 52;
/** The page's margin and the card's padding, both sides. */
const AROUND_GRID = 56;

function letterWidth(letter: string): number {
    if (/[fijlrtI.,'’]/.test(letter)) {
        return 0.35;
    }
    if (/[mw]/i.test(letter)) {
        return 0.95;
    }
    return letter === letter.toLowerCase() ? 0.6 : 0.72;
}

/** The longest word in em, just over its width in both platforms' semibold. A word that does not fit breaks. */
function longestWord(label: string): number {
    return Math.max(...label.split(/[\s-]+/).map((word) => [...word].reduce((sum, l) => sum + letterWidth(l), 0)));
}

function LogoLine({ item, width }: { item: LogoGridItem; width: number }) {
    return (
        <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="button"
            className="flex-row items-center gap-3 py-2 active:opacity-60"
            onPress={item.onPress}
        >
            {item.logo}
            <Text
                className="text-subtitle font-sans-semibold text-foreground flex-1"
                maxFontSizeMultiplier={Math.max(1, (width - LINE_LOGO) / (longestWord(item.label) * LINE_SIZE))}
            >
                {item.label}
            </Text>
        </Pressable>
    );
}

function LogoButton({ item, width }: { item: LogoGridItem; width: DimensionValue }) {
    return (
        <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="button"
            className="items-center gap-1.5 px-0.5 py-1.5 active:opacity-60"
            onPress={item.onPress}
            style={{ width }}
        >
            {item.logo}
            <Text className="text-label font-sans-semibold text-foreground text-center" numberOfLines={3}>
                {item.label}
            </Text>
        </Pressable>
    );
}

/** Things to connect or import, each its own logo and name. Goes in a `SettingsCard`. */
export function LogoGrid({ columns = 4, items, layout = "grid" }: LogoGridProps) {
    const largeText = useAccessibilityTextSize();
    const { fontScale, width: windowWidth } = useWindowDimensions();
    const [width, setWidth] = useState(windowWidth - AROUND_GRID);
    const cell = Math.max(...items.map(({ label }) => longestWord(label))) * LABEL_SIZE * fontScale + CELL_PADDING;
    const fitting = ([5, 4, 3] as const).find((count) => count <= columns && cell * count <= width);
    if (layout === "rail" && !largeText) {
        return (
            <ScrollView
                className="-mx-3"
                contentContainerClassName="px-2 py-2"
                horizontal
                showsHorizontalScrollIndicator={false}
            >
                {items.map((item) => (
                    <LogoButton item={item} key={item.id} width={Math.max(RAIL_CELL, Math.ceil(cell))} />
                ))}
            </ScrollView>
        );
    }
    const byLine = largeText || fitting === undefined;
    return (
        <View
            className={byLine ? "py-1" : "flex-row flex-wrap py-2"}
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        >
            {items.map((item) =>
                byLine ? (
                    <LogoLine item={item} key={item.id} width={width} />
                ) : (
                    <LogoButton item={item} key={item.id} width={`${100 / fitting}%`} />
                )
            )}
        </View>
    );
}
