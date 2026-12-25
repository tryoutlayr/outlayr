import { HugeiconsIcon } from "@hugeicons/react";

import { GLYPH_RAMP, glyphShade, TILE_WASH_OPACITY, tileRadius, withAlpha } from "../../../../native/src/theme/shade";
import { useReplica } from "./canvas";
import { solidCategoryIcon } from "./icons";

export interface CategoryIconTileProps {
    color: string;
    future?: boolean;
    icon: string | null;
    logo?: string | null;
    radius?: number;
    size?: number;
}

export function CategoryIconTile({
    color,
    future = false,
    icon,
    logo = null,
    radius,
    size = 34,
}: CategoryIconTileProps) {
    const { theme } = useReplica();
    const corner = radius ?? tileRadius(size);
    if (logo) {
        return (
            <div
                style={{
                    borderRadius: corner,
                    height: size,
                    opacity: future ? 0.6 : 1,
                    overflow: "hidden",
                    width: size,
                }}
            >
                <img
                    alt=""
                    height={size}
                    loading="lazy"
                    src={`/media/logos/${logo}.webp`}
                    style={{ height: size, left: 0, objectFit: "cover", position: "absolute", top: 0, width: size }}
                    width={size}
                />
                <div
                    style={{
                        border: `${future ? 2 : 1}px solid ${withAlpha(color, future ? 0.73 : 0.2)}`,
                        borderRadius: corner,
                        inset: 0,
                        position: "absolute",
                    }}
                />
            </div>
        );
    }
    const surface = future
        ? { border: `2px dashed ${withAlpha(color, 0.73)}` }
        : { backgroundColor: withAlpha(color, TILE_WASH_OPACITY) };
    return (
        <div
            style={{
                alignItems: "center",
                borderRadius: corner,
                height: size,
                justifyContent: "center",
                opacity: future ? 0.6 : 1,
                width: size,
                ...surface,
            }}
        >
            <HugeiconsIcon
                color={glyphShade(color, theme === "dark")}
                icon={solidCategoryIcon(icon)}
                size={GLYPH_RAMP.get(size) ?? Math.round(size * 0.52)}
            />
        </div>
    );
}
