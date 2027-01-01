import { Platform, Pressable, useWindowDimensions, View } from "react-native";

import { CategoryIcon } from "@/components/category-icon";
import { fittingSize, longestWord, textWidth } from "@/components/settings/fitting-size";
import { Text } from "@/components/text";
import { LARGEST_STANDARD_FONT_SCALE } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useAreaColors } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

export const SYMBOL_GAP = 2;
export const SYMBOL_MARGIN = 16;
/** Inside a group's card, around its cells. */
export const SYMBOL_CARD_PADDING = 8;
export const SYMBOL_CARD_RADIUS = 20;
const CELL_RADIUS = 12;
const EMOJI_SIZE = 26;
const GLYPH_SIZE = 24;
const LARGEST_NAME_SCALE = 2;
const NAME_SIZE = 11;
const NAME_PADDING = 2;
/** Narrower than this, the longest names shrink too far to read. */
const MIN_NAMED_CELL = 62;

function cellWidth(width: number, columns: number): number {
    return Math.floor((width - (SYMBOL_MARGIN + SYMBOL_CARD_PADDING) * 2 - SYMBOL_GAP * (columns - 1)) / columns);
}

const MIN_CELL = Platform.OS === "android" ? 48 : 44;
const EMOJI_COLUMNS = 7;

/** Seven to a row, or as many as still make a full touch target on a narrow phone. */
export function emojiGrid(width: number) {
    let columns = EMOJI_COLUMNS;
    while (cellWidth(width, columns) < MIN_CELL && columns > 1) {
        columns -= 1;
    }
    return { cell: cellWidth(width, columns), columns };
}

/** Fewer to a row as the text grows or the phone narrows, so the names under the icons still fit. */
export function iconGrid(width: number, fontScale: number) {
    const usual = cellWidth(width, 5) < MIN_NAMED_CELL ? 4 : 5;
    const standard = fontScale > LARGEST_STANDARD_FONT_SCALE ? 3 : usual;
    const columns = fontScale > LARGEST_NAME_SCALE ? 2 : standard;
    return { cell: cellWidth(width, columns), columns };
}

interface SymbolCellProps {
    onPress: () => void;
    selected: boolean;
    size: number;
}

export function SymbolIconCell({
    iconKey,
    label,
    selected,
    size,
    onPress,
}: SymbolCellProps & { iconKey: string; label: string }) {
    const colors = useColors();
    const { ground, ink } = useAreaColors("ledger");
    const { fontScale } = useWindowDimensions();
    const singleWord = !label.includes(" ");
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={{
                alignItems: "center",
                backgroundColor: selected ? ground : undefined,
                borderRadius: CELL_RADIUS,
                gap: 6,
                minHeight: Math.min(size, 72),
                paddingBottom: 6,
                paddingTop: 10,
                width: size,
            }}
        >
            <CategoryIcon color={selected ? ink : colors.foreground} name={iconKey} size={GLYPH_SIZE} type="solid" />
            {/* A single long word shrinks to fit; on two lines it would break in the middle. Android's own shrinking
                stops early and drops the last letters, so there the size is worked out. */}
            <Text
                adjustsFontSizeToFit={singleWord && Platform.OS !== "android"}
                ellipsizeMode="tail"
                minimumFontScale={0.5}
                numberOfLines={singleWord ? 1 : 2}
                style={{
                    color: selected ? ink : colors.muted,
                    fontSize:
                        Platform.OS === "android"
                            ? fittingSize(
                                  NAME_SIZE,
                                  singleWord ? textWidth(label) : longestWord(label),
                                  size - NAME_PADDING * 2,
                                  fontScale
                              )
                            : NAME_SIZE,
                    fontWeight: selected ? "600" : "400",
                    lineHeight: 14,
                    paddingHorizontal: NAME_PADDING,
                    textAlign: "center",
                    width: size,
                }}
            >
                {label}
            </Text>
        </Pressable>
    );
}

export function SymbolEmojiCell({ emoji, selected, size, onPress }: SymbolCellProps & { emoji: string }) {
    const { ground } = useAreaColors("ledger");
    return (
        <Pressable
            accessibilityLabel={emoji}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={{
                alignItems: "center",
                backgroundColor: selected ? ground : undefined,
                borderRadius: CELL_RADIUS,
                height: size,
                justifyContent: "center",
                width: size,
            }}
        >
            <Text style={{ fontSize: EMOJI_SIZE }}>{emoji}</Text>
        </Pressable>
    );
}

const SWATCH = 34;
const RING_INSET = 3;
const SWATCH_BOX = SWATCH + RING_INSET * 2;

export function ColorSwatch({
    hex,
    label,
    selected,
    used = false,
    hitSlop,
    onPress,
}: {
    hex: string;
    hitSlop?: number;
    label: string;
    selected: boolean;
    used?: boolean;
    onPress: () => void;
}) {
    const colors = useColors();
    const t = useTranslation();
    const dimmed = used && !selected;
    return (
        <Pressable
            accessibilityHint={dimmed ? t("transaction.identity.colorUsed") : undefined}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            disabled={dimmed}
            hitSlop={hitSlop}
            onPress={onPress}
            style={({ pressed }) => ({
                alignItems: "center",
                height: SWATCH_BOX,
                justifyContent: "center",
                transform: [{ scale: pressed ? 0.92 : 1 }],
                width: SWATCH_BOX,
            })}
        >
            <View
                style={{
                    backgroundColor: hex,
                    borderColor: withAlpha(colors.foreground, 0.12),
                    borderRadius: SWATCH / 2,
                    borderWidth: dimmed ? 1 : 0,
                    height: SWATCH,
                    opacity: dimmed ? 0.3 : 1,
                    width: SWATCH,
                }}
            />
            {selected ? (
                <View
                    pointerEvents="none"
                    style={{
                        borderColor: colors.foreground,
                        borderRadius: SWATCH_BOX / 2,
                        borderWidth: 2,
                        height: SWATCH_BOX,
                        position: "absolute",
                        width: SWATCH_BOX,
                    }}
                />
            ) : null}
        </Pressable>
    );
}
