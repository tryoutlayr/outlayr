import { Text, View } from "react-native";

import { CategoryIcon } from "@/components/category-icon";
import { ICON_TILE_SIZE } from "@/components/settings/icon-tile";
import { TILE_WASH_OPACITY, tileHighlight, withAlpha } from "@/theme/shade";

const CORNER = 0.3;
const GLYPH = 0.6;

interface CategoryTileProps {
    color: string;
    emoji: string | null;
    icon: string | null;
    size?: number;
}

/** A category's symbol as Settings draws its icons: white on the category's colour, or an emoji on a wash of it. */
export function CategoryTile({ color, emoji, icon, size = ICON_TILE_SIZE }: CategoryTileProps) {
    const glyph = Math.round(size * GLYPH);
    const showsEmoji = !icon && emoji !== null;
    return (
        <View
            className="items-center justify-center"
            style={{
                backgroundColor: showsEmoji ? withAlpha(color, TILE_WASH_OPACITY) : color,
                borderCurve: "continuous",
                borderRadius: size * CORNER,
                experimental_backgroundImage: showsEmoji
                    ? undefined
                    : `linear-gradient(${tileHighlight(color)}, ${color})`,
                height: size,
                width: size,
            }}
        >
            {showsEmoji ? (
                <Text maxFontSizeMultiplier={1} style={{ fontSize: glyph, lineHeight: glyph * 1.2 }}>
                    {emoji}
                </Text>
            ) : (
                <CategoryIcon color="#ffffff" name={icon} size={glyph} type="solid" />
            )}
        </View>
    );
}
