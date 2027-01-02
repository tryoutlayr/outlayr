import { HugeiconsIcon } from "@hugeicons/react-native";
import { View } from "react-native";

import { tileHighlight } from "@/theme/shade";

import type { SettingsIconName } from "./settings-icons";
import { ICON_TINTS, solidIcon } from "./settings-solid-icons";
import type { IconTint } from "./settings-solid-icons";

export const ICON_TILE_SIZE = 29;

const CORNER = 0.3;
const GLYPH = 0.6;

export interface IconTileProps {
    icon: SettingsIconName;
    size?: number;
    /** Overrides the icon's own colour. */
    tint?: IconTint;
}

/** A white glyph on its colour. Does not grow with the text, as the system's own Settings icons do not. */
export function IconTile({ icon, size = ICON_TILE_SIZE, tint }: IconTileProps) {
    const solid = solidIcon(icon);
    const color = ICON_TINTS[tint ?? solid.tint];
    return (
        <View
            className="items-center justify-center"
            style={{
                borderCurve: "continuous",
                borderRadius: size * CORNER,
                experimental_backgroundImage: `linear-gradient(${tileHighlight(color)}, ${color})`,
                height: size,
                width: size,
            }}
        >
            <HugeiconsIcon color="#ffffff" icon={solid.glyph} size={Math.round(size * GLYPH)} />
        </View>
    );
}
