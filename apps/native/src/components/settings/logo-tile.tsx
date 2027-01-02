import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useColors } from "@/theme/use-colors";

import { useArea } from "./area-context";

const CORNER = 0.27;

export interface LogoTileProps {
    /** The brand's own ground. White unless its mark needs another. */
    background?: string;
    /** The mark, about 60% of `size`. */
    children: ReactNode;
    size?: number;
}

/** A brand's mark on its tile: 40 in a grid, 36 at the head of a row, 25 in a `LogoStack`. */
export function LogoTile({ background = "#ffffff", children, size = 40 }: LogoTileProps) {
    const colors = useColors();
    return (
        // The hairline keeps white tiles visible in light mode and black ones in dark mode.
        <View
            className="items-center justify-center overflow-hidden"
            style={{
                backgroundColor: background,
                borderColor: colors.border,
                borderCurve: "continuous",
                borderRadius: size * CORNER,
                borderWidth: StyleSheet.hairlineWidth,
                height: size,
                width: size,
            }}
        >
            {children}
        </View>
    );
}

export interface LogoStackProps {
    logos: readonly { id: string; logo: ReactNode }[];
    /** The size of each logo, for the corner cut around it. */
    size?: number;
}

/** Logo tiles side by side, each cut out of the one before it by the area's own colour. For an `AreaTile`'s art. */
export function LogoStack({ logos, size = 25 }: LogoStackProps) {
    const { ground } = useArea();
    return (
        <View className="flex-row pl-1.5">
            {logos.map(({ id, logo }) => (
                <View
                    className="-ml-1.5 p-0.5"
                    key={id}
                    style={{ backgroundColor: ground, borderCurve: "continuous", borderRadius: size * CORNER + 2 }}
                >
                    {logo}
                </View>
            ))}
        </View>
    );
}
