import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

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
    /** At most. A label shrinks a little to keep its longest word whole, then the grid drops to as few as three. */
    columns?: 3 | 4 | 5;
    items: readonly LogoGridItem[];
    /** `rail` is one row that scrolls sideways past the card's edge. The largest text sizes list either one by line. */
    layout?: "grid" | "rail";
}

/** `text-label` and `text-subtitle`. */
const LABEL_SIZE = 12;
const LINE_SIZE = 15;
/** How far a label shrinks before the grid drops a column. */
const SMALLEST = 0.85;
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

/** `size`, or the largest one that keeps every word whole in `room`. */
function fittingSize(label: string, size: number, room: number, fontScale: number): number {
    return Math.min(size, room / (longestWord(label) * fontScale));
}

function LogoLine({ item, width }: { item: LogoGridItem; width: number }) {
    const { fontScale } = useWindowDimensions();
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
                style={{ fontSize: fittingSize(item.label, LINE_SIZE, width - LINE_LOGO, fontScale) }}
            >
                {item.label}
            </Text>
        </Pressable>
    );
}

function LogoButton({ item, width }: { item: LogoGridItem; width: number }) {
    const { fontScale } = useWindowDimensions();
    return (
        <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="button"
            className="items-center gap-1.5 py-1.5 active:opacity-60"
            onPress={item.onPress}
            style={{ width }}
        >
            {item.logo}
            <Text
                className="text-label font-sans-semibold text-foreground text-center"
                numberOfLines={3}
                style={{ fontSize: fittingSize(item.label, LABEL_SIZE, width, fontScale) }}
            >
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
    const word = Math.max(...items.map(({ label }) => longestWord(label))) * LABEL_SIZE * fontScale;
    if (layout === "rail" && !largeText) {
        return (
            <ScrollView
                className="-mx-3"
                contentContainerClassName="px-2 py-2"
                horizontal
                showsHorizontalScrollIndicator={false}
            >
                {items.map((item) => (
                    <LogoButton item={item} key={item.id} width={Math.max(RAIL_CELL, Math.ceil(word))} />
                ))}
            </ScrollView>
        );
    }
    const count = ([5, 4, 3] as const).find((n) => n <= columns && width / n >= word * SMALLEST) ?? 3;
    return (
        <View
            className={largeText ? "py-1" : "flex-row flex-wrap py-2"}
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        >
            {items.map((item) =>
                largeText ? (
                    <LogoLine item={item} key={item.id} width={width} />
                ) : (
                    <LogoButton item={item} key={item.id} width={Math.floor(width / count)} />
                )
            )}
        </View>
    );
}
