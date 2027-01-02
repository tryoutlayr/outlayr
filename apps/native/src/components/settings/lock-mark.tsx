import FaceIdIcon from "@hugeicons-pro/core-solid-rounded/FaceIdIcon";
import FingerprintPatternIcon from "@hugeicons-pro/core-solid-rounded/FingerprintPatternIcon";
import SquareUnlock02Icon from "@hugeicons-pro/core-solid-rounded/SquareUnlock02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { Platform, View } from "react-native";
import Animated, { useAnimatedStyle, withSpring, withTiming } from "react-native-reanimated";

import { DISSOLVE_MS, EASE_DISSOLVE, SPRING } from "@/theme/motion";

import { useArea } from "./area-context";

const OUTER_RING = 132;
const INNER_RING = 94;
const LOCK_GLYPH = 50;
const OPEN_GLYPH = 48;
const SHRUNK = 0.4;

function Ring({ color, opacity, size }: { color: string; opacity: number; size: number }) {
    return (
        <View
            className="absolute rounded-full border-2"
            style={{ borderColor: color, height: size, opacity, width: size }}
        />
    );
}

function Glyph({ color, icon, shown, size }: { color: string; icon: IconSvgElement; shown: boolean; size: number }) {
    const style = useAnimatedStyle(() => ({
        opacity: withTiming(shown ? 1 : 0, { duration: DISSOLVE_MS, easing: EASE_DISSOLVE }),
        transform: [{ scale: withSpring(shown ? 1 : SHRUNK, SPRING.settle) }],
    }));
    return (
        <Animated.View className="absolute" style={style}>
            <HugeiconsIcon color={color} icon={icon} size={size} />
        </Animated.View>
    );
}

/** What opens the app, in two rings. On iOS an open lock takes its place when the app lock is off. */
export function LockMark({ fingerprint, on }: { fingerprint: boolean; on: boolean }) {
    const { ink } = useArea();
    const swaps = Platform.OS === "ios";
    return (
        <View
            accessibilityElementsHidden
            className="items-center justify-center"
            importantForAccessibility="no-hide-descendants"
            // The words under it sit against the inner ring, over the foot of the outer one.
            style={{ height: OUTER_RING, marginBottom: (INNER_RING - OUTER_RING) / 2, width: OUTER_RING }}
        >
            <Ring color={ink} opacity={0.1} size={OUTER_RING} />
            <Ring color={ink} opacity={0.2} size={INNER_RING} />
            <Glyph
                color={ink}
                icon={fingerprint ? FingerprintPatternIcon : FaceIdIcon}
                shown={on || !swaps}
                size={LOCK_GLYPH}
            />
            {swaps ? <Glyph color={ink} icon={SquareUnlock02Icon} shown={!on} size={OPEN_GLYPH} /> : null}
        </View>
    );
}
