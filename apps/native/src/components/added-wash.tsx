import { StyleSheet } from "react-native";
import Animated, {
    ReduceMotion,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withTiming,
} from "react-native-reanimated";

import { useOnMount } from "@/lib/lifecycle";
import { EASE_DISSOLVE } from "@/theme/motion";
import { useAreaColors } from "@/theme/use-area-colors";

const HOLD_MS = 1600;
const FADE_MS = 600;

/** Tints a row that was just added, from behind its content, and lets the tint go. */
export function AddedWash({ onShown }: { onShown?: () => void }) {
    const { ground } = useAreaColors("ledger");
    const opacity = useSharedValue(1);
    useOnMount(() => {
        onShown?.();
        // Runs under Reduce Motion too: nothing moves, and skipping it would drop the tint before it is seen.
        const fade = { duration: FADE_MS, easing: EASE_DISSOLVE, reduceMotion: ReduceMotion.Never };
        opacity.set(withDelay(HOLD_MS, withTiming(0, fade), ReduceMotion.Never));
        return undefined;
    });
    const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
    return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: ground }, style]} />;
}
