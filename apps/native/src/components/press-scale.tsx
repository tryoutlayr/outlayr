import { Pressable } from "react-native";
import type { PressableProps } from "react-native";
import {
    createAnimatedComponent,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSpring,
} from "react-native-reanimated";

import { PRESS_SCALE, SPRING } from "@/theme/motion";

const AnimatedPressable = createAnimatedComponent(Pressable);

export type PressScaleProps = Omit<PressableProps, "style"> & {
    className?: string;
    /** Opacity while held, as a fraction of resting. 1 keeps it. */
    pressOpacity?: number;
    /** Scale while held. Rows give less than buttons: 3% of a full-width row is a visible lurch. */
    pressScale?: number;
    /** Opacity at rest, e.g. a disabled dim. A static opacity class would lose to the animated style. */
    restOpacity?: number;
};

/**
 * A Pressable that gives under the finger on `SPRING.press`. The spring retargets, so a quick tap-release reverses
 * from wherever it is. Reduce Motion keeps the opacity cue and drops the scale.
 */
export function PressScale({
    onPressIn,
    onPressOut,
    pressOpacity = 1,
    pressScale = PRESS_SCALE,
    restOpacity = 1,
    ...props
}: PressScaleProps) {
    const reduced = useReducedMotion();
    const pressed = useSharedValue(0);
    const shrink = reduced ? 1 : pressScale;
    const style = useAnimatedStyle(() => ({
        opacity: restOpacity * (1 + pressed.get() * (pressOpacity - 1)),
        transform: [{ scale: 1 + pressed.get() * (shrink - 1) }],
    }));
    return (
        <AnimatedPressable
            {...props}
            onPressIn={(event) => {
                pressed.set(withSpring(1, SPRING.press));
                onPressIn?.(event);
            }}
            onPressOut={(event) => {
                pressed.set(withSpring(0, SPRING.press));
                onPressOut?.(event);
            }}
            style={style}
        />
    );
}
