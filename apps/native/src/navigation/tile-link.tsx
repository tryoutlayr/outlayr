import { Link } from "expo-router";
import type { Href, LinkProps } from "expo-router";
import type { ReactElement } from "react";
import { View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { useTileStill } from "./tile-still";

/** Settings pages with no parameters of their own, so the path is also the route's name. */
type TileHref = SettingsPath<Extract<Href, string>>;

/** Without the route types Expo generates, as in CI, every `Href` is a plain string. */
type SettingsPath<T extends string> = T extends `/settings/${string}`
    ? T
    : string extends T
      ? `/settings/${string}`
      : never;

export interface TileLinkProps {
    /** One pressable. It takes the tap; its own `onPress` still runs. */
    children: ReactElement;
    /** The tile's background, which covers the page while it is small (Android). */
    color: string;
    href: TileHref;
    /** `event.preventDefault()` keeps the page from opening, for a wide screen that shows it beside the list. */
    onPress?: LinkProps["onPress"];
    /** Where the tile sits among the others: width, flex, margins. */
    style?: StyleProp<ViewStyle>;
}

/** A tile that grows into its page and takes it back. Timing and the drag back are Apple's own zoom transition. */
export function TileLink({ children, href, onPress, style }: TileLinkProps) {
    const still = useTileStill();
    return (
        <View style={style}>
            <Link asChild href={href} onPress={onPress}>
                <Link.Trigger withAppleZoom={!still}>{children}</Link.Trigger>
            </Link>
        </View>
    );
}
