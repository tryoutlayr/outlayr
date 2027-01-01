import { useState } from "react";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { PressScale } from "@/components/press-scale";
import type { PressScaleProps } from "@/components/press-scale";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize, useTitleLineHeight } from "@/hooks/use-accessibility-text-size";
import { useScreenSize } from "@/navigation/screen-frame";
import { withAlpha } from "@/theme/shade";
import { useAreaColors, useDarkArea } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

import { AreaContext, useArea } from "./area-context";
import { AreaRow } from "./area-row";
import { fittingSize, longestWord, textWidth } from "./fitting-size";
import { IconTile } from "./icon-tile";
import type { SettingsIconName } from "./settings-icons";

const ICON = 26;
/** `text-subtitle` and `text-footnote`. */
const TITLE_SIZE = 15;
const DETAIL_SIZE = 13;
const BOLD = 1.03;
/** How far a title shrinks to stay on one line. */
const SMALLEST = 0.85;
/** The page's margins and the gap of a pair, then the padding of each tile. */
const AROUND_PAIR = 42;
const AROUND_WORDS = 18;
/** From the top of the picture to the title, and how far the title may run under a taller one. */
const ABOVE_TITLE = 32;
const UNDER_ART = 12;
/** `--income` of the dark theme, for an area that is dark in the light one too. */
const INCOME_ON_DARK = "#3fd99b";

export interface AreaTileProps extends Omit<PressScaleProps, "children" | "className"> {
    /** Spoken and drawn, already formatted. */
    amount?: string;
    area: SettingsArea;
    /** Hangs from the top right corner, at most 58 by 46: a `LogoStack` or a picture. Decoration, never spoken. */
    art?: ReactNode;
    detail?: string;
    icon: SettingsIconName;
    /** Whether `art` says something about the area, as its logos do, so a row in the list of a wide screen keeps it. */
    artInRow?: boolean;
    /** Set beside its page on a wide screen, which draws the area as a row of a list: whether that page is open. */
    selected?: boolean;
    /** An `AreaTileBadge` in the place of `art`, spoken with the title. */
    status?: { label: string; on: boolean };
    title: string;
    /** One full-width line instead of half a row. */
    wide?: boolean;
}

/** An area on the Settings home. Every other prop reaches the Pressable, so it can be the child of a `Link asChild`. */
export function AreaTile({ artInRow = false, selected, ...tile }: AreaTileProps) {
    if (selected === undefined) {
        return <Tile {...tile} />;
    }
    const { art, status: _, wide: __, ...row } = tile;
    return <AreaRow {...row} art={artInRow ? art : undefined} selected={selected} />;
}

function Tile({
    amount,
    area,
    art,
    detail,
    icon,
    status,
    title,
    wide = false,
    ...pressable
}: Omit<AreaTileProps, "artInRow" | "selected">) {
    const { ground, ink } = useAreaColors(area);
    const largeText = useAccessibilityTextSize();
    const { fontScale } = useWindowDimensions();
    const screen = useScreenSize();
    const [room, setRoom] = useState(
        wide || largeText ? Number.POSITIVE_INFINITY : (screen.width - AROUND_PAIR) / 2 - AROUND_WORDS
    );
    const [artSize, setArtSize] = useState({ height: 0, width: 0 });
    const line = textWidth(title) * BOLD;
    const oneLine = fittingSize(TITLE_SIZE, line, room, fontScale);
    const titleSize =
        oneLine >= TITLE_SIZE * SMALLEST
            ? oneLine
            : fittingSize(TITLE_SIZE, longestWord(title) * BOLD, room, fontScale);
    const crowded = Math.min(line * titleSize * fontScale, room) > room - artSize.width + UNDER_ART;
    const artScale = crowded ? Math.min(1, ABOVE_TITLE / artSize.height) : 1;
    const detailSize = detail ? fittingSize(DETAIL_SIZE, longestWord(detail), room, fontScale) : DETAIL_SIZE;
    const titleLine = useTitleLineHeight(titleSize * 1.2);
    const detailLine = useTitleLineHeight(detailSize * 1.23);
    const words = (
        <View
            className={cn("shrink", !largeText && (wide ? "flex-1" : "-mr-1.5"))}
            onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}
        >
            <Text
                className="text-subtitle font-sans-bold"
                numberOfLines={largeText ? undefined : 2}
                style={{ color: ink, fontSize: titleSize, lineHeight: titleLine }}
            >
                {title}
            </Text>
            {detail ? (
                <Text className="text-footnote" style={{ color: ink, fontSize: detailSize, lineHeight: detailLine }}>
                    {detail}
                </Text>
            ) : null}
        </View>
    );
    const figure = amount ? (
        <Text
            adjustsFontSizeToFit={largeText}
            className="text-callout font-sans-bold tabular-nums"
            numberOfLines={1}
            style={{ color: ink }}
        >
            {amount}
        </Text>
    ) : null;
    const picture =
        art || status ? (
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {status ? <AreaTileBadge label={status.label} on={status.on} /> : art}
            </View>
        ) : null;
    return (
        <PressScale
            accessibilityLabel={[title, status?.label, detail, amount].filter(Boolean).join(", ")}
            accessibilityRole="button"
            {...pressable}
            className="flex-1"
        >
            <View
                className={cn(
                    "flex-1 overflow-hidden rounded-[20px] px-3 pt-2.5 pb-[9px]",
                    wide && !largeText ? "min-h-[70px] flex-row items-center gap-2.5" : "min-h-[84px] justify-between"
                )}
                style={{ backgroundColor: ground, borderCurve: "continuous" }}
            >
                <AreaContext value={area}>
                    {wide && !largeText ? (
                        <>
                            <IconTile icon={icon} size={ICON} />
                            {words}
                            <View className="items-end gap-1">
                                {figure}
                                {picture}
                            </View>
                        </>
                    ) : (
                        <>
                            {largeText ? null : (
                                <View
                                    className="absolute top-2 right-2.5"
                                    onLayout={({ nativeEvent }) => setArtSize(nativeEvent.layout)}
                                    style={{ transform: [{ scale: artScale }], transformOrigin: "top right" }}
                                >
                                    {picture}
                                </View>
                            )}
                            <View className="flex-row items-start justify-between gap-2 pb-1">
                                <IconTile icon={icon} size={ICON} />
                                {largeText ? picture : null}
                            </View>
                            {words}
                            {figure}
                        </>
                    )}
                </AreaContext>
            </View>
        </PressScale>
    );
}

/** Two tiles side by side, as tall as the taller one. The largest text sizes give each its own line. */
export function AreaTilePair({ children }: { children: readonly [ReactNode, ReactNode] }) {
    const [first, second] = children;
    const largeText = useAccessibilityTextSize();
    return (
        // Without the key, tiles already on screen keep their stacked width when the text gets smaller, and run off it.
        <View className={cn("gap-2.5", !largeText && "flex-row")} key={largeText ? "stacked" : "paired"}>
            <View className={largeText ? undefined : "flex-1"}>{first}</View>
            <View className={largeText ? undefined : "flex-1"}>{second}</View>
        </View>
    );
}

/** The state of an area, on its tile. The dot shows only while it is on. */
export function AreaTileBadge({ label, on }: { label: string; on: boolean }) {
    const { area, ink } = useArea();
    const colors = useColors();
    const dot = useDarkArea(area) ? INCOME_ON_DARK : colors.income;
    return (
        <View
            className="flex-row items-center gap-1.5 rounded-full px-2 py-1"
            style={{ backgroundColor: withAlpha(ink, 0.16) }}
        >
            {on ? <View className="size-[7px] rounded-full" style={{ backgroundColor: dot }} /> : null}
            <Text className="text-label font-sans-bold" style={{ color: ink }}>
                {label}
            </Text>
        </View>
    );
}
