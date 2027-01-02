import { requireNativeView } from "expo";
import { Link, useIsFocused, useNavigation } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router";
import type { ParamListBase } from "expo-router/react-navigation";
import { useRef } from "react";
import type { ReactNode } from "react";
import { processColor } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { useWhen } from "@/lib/lifecycle";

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
    const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
    const focused = useIsFocused();
    const opened = useRef(false);

    // The page takes Android's one action bar, and a screen left under a see-through page never takes it back: its
    // header loses its buttons. A new value for any header prop makes it do so, and Android does not draw this one.
    // Never on blur, which would take the bar from the page that is opening.
    useWhen(focused, () => {
        if (opened.current) {
            opened.current = false;
            navigation.setOptions({ headerBackTitle: String(performance.now()) });
        }
        return undefined;
    });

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
                    opened.current = true;
                    onPress?.(event);
                }}
            >
                {children}
            </Link>
        </NativeTile>
    );
};
