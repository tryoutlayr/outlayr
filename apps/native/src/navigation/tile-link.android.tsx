import { requireNativeView } from "expo";
import { Link, useNavigation } from "expo-router";
import type { ReactNode } from "react";
import { processColor } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import type { TileLink as TileLinkBase } from "./tile-link";
import { useTileStill } from "./tile-still";

export type { TileLinkProps } from "./tile-link";

interface NativeTileProps {
    children: ReactNode;
    color: ReturnType<typeof processColor>;
    style: StyleProp<ViewStyle>;
    tile: string;
}

const NativeTile = requireNativeView<NativeTileProps>("TileTransition");

export const TileLink: typeof TileLinkBase = ({ children, color, href, onPress, style }) => {
    const still = useTileStill();
    const navigation = useNavigation();
    return (
        // Unnamed while still, so a page that opened on a folded screen does not fly back into a wide one.
        <NativeTile color={processColor(color)} style={style} tile={still ? "" : href}>
            <Link
                asChild
                href={still ? href : `${href}?tile=${encodeURIComponent(href)}`}
                onPress={(event) => {
                    // The page mounts a moment after the tap, so a second tap still reaches the tile.
                    if (!navigation.isFocused()) {
                        event.preventDefault();
                        return;
                    }
                    onPress?.(event);
                }}
            >
                {children}
            </Link>
        </NativeTile>
    );
};
