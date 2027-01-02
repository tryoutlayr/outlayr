import type { ReactNode } from "react";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import type { WithTimingConfig } from "react-native-reanimated";

export interface FoldProps {
    children: ReactNode;
    /** Hides what sticks out while it moves. Leave it off for content with a shadow. */
    clip?: boolean;
    open: boolean;
    timing: WithTimingConfig;
}

/** Content that takes its room or gives it back, moving what follows along with it. Stays mounted while closed. */
export function Fold({ children, clip = false, open, timing }: FoldProps) {
    const contentHeight = useSharedValue(0);
    const shown = useDerivedValue(() => withTiming(open ? 1 : 0, timing));
    // `auto` at rest, so content that grows by itself is not held to the last height measured.
    const style = useAnimatedStyle(() => ({
        height: shown.get() === 1 ? "auto" : contentHeight.get() * shown.get(),
        opacity: shown.get(),
    }));
    // Out of the flow while it moves: a child in the flow of a closed parent is measured as zero.
    const contentStyle = useAnimatedStyle(() => ({ position: shown.get() === 1 ? "relative" : "absolute" }));
    return (
        <Animated.View
            accessibilityElementsHidden={!open}
            importantForAccessibility={open ? "auto" : "no-hide-descendants"}
            pointerEvents={open ? "auto" : "none"}
            style={[clip && { overflow: "hidden" }, style]}
        >
            <Animated.View
                onLayout={({ nativeEvent: { layout } }) => contentHeight.set(layout.height)}
                style={[{ width: "100%" }, contentStyle]}
            >
                {children}
            </Animated.View>
        </Animated.View>
    );
}
