import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useColors } from "@/theme/use-colors";

const BARS = [
    0.42, 0.9, 0.72, 1, 0.88, 0.65, 0.5, 0.82, 0.96, 0.6, 0.45, 0.9, 0.78, 1, 0.7, 0.52, 0.86, 0.68, 0.46, 0.8, 0.92,
    0.6, 0.4, 0.7,
];
const BASE_HEIGHT = 4;
const RANGE = 21;

function WaveBar({ color, level, multiplier }: { color: string; level: SharedValue<number>; multiplier: number }) {
    const reduced = useReducedMotion();
    const style = useAnimatedStyle(() => {
        const sample = reduced ? 0.6 : Math.min(1, Math.max(0, level.get()));
        return { height: BASE_HEIGHT + sample * RANGE * multiplier };
    });
    return <Animated.View style={[{ backgroundColor: color, borderRadius: 2, width: 3 }, style]} />;
}

export function OriWaveform({ level }: { level: SharedValue<number> }) {
    const colors = useColors();
    return (
        <View
            accessibilityElementsHidden
            className="h-8 flex-1 flex-row items-center gap-[3px] overflow-hidden"
            importantForAccessibility="no-hide-descendants"
        >
            {BARS.map((multiplier, index) => (
                <WaveBar color={colors.tint} key={index} level={level} multiplier={multiplier} />
            ))}
        </View>
    );
}
