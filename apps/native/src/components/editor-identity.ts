import { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { useKeyboardEvent } from "@/hooks/use-keyboard-height";
import { glowFromEmoji } from "@/theme/glow";

export function useKeyboardLift(bottom: number) {
    const keyboardLift = useSharedValue(0);
    useKeyboardEvent("keyboardWillShow", (event) => {
        keyboardLift.set(withTiming(Math.max(0, event.endCoordinates.height - bottom), { duration: event.duration }));
    });
    useKeyboardEvent("keyboardWillHide", (event) => {
        keyboardLift.set(withTiming(0, { duration: event.duration }));
    });
    return useAnimatedStyle(() => ({ transform: [{ translateY: -keyboardLift.get() }] }));
}

export function curtainHuesFor(photoUri: string | null, emoji: string | null, tint: string): string[] {
    return emoji && !photoUri ? [...glowFromEmoji(emoji).slice(0, 2), tint] : [tint];
}
