import { useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useOnMount } from "@/lib/lifecycle";
import { DISSOLVE_MS, EASE_DISSOLVE } from "@/theme/motion";

type SwapKey = string | number | boolean;

interface Layer {
    key: SwapKey;
    node: ReactNode;
}

const SWAP_IN = FadeIn.duration(DISSOLVE_MS).easing(EASE_DISSOLVE.factory()).reduceMotion(ReduceMotion.System);

/**
 * A control's label that crossfades when `swapKey` changes ("Save" to "Saving…"), instead of cutting at once. The old
 * label fades out over the new one from the same centre. Pass children that render their own text styles.
 */
export function SwapLabel({ children, swapKey }: { children: ReactNode; swapKey: SwapKey }) {
    const [shown, setShown] = useState<Layer>({ key: swapKey, node: children });
    const [leaving, setLeaving] = useState<Layer | null>(null);
    if (shown.key !== swapKey) {
        setLeaving(shown);
        setShown({ key: swapKey, node: children });
    } else if (shown.node !== children) {
        // Keep the snapshot current, so a swap fades out what was last on screen, not what the key first showed.
        setShown({ key: swapKey, node: children });
    }
    return (
        <View className="items-center justify-center">
            <Animated.View entering={leaving === null ? undefined : SWAP_IN} key={`in-${String(swapKey)}`}>
                {children}
            </Animated.View>
            {leaving === null ? null : (
                <FadingOut key={`out-${String(leaving.key)}`} onDone={() => setLeaving(null)}>
                    {leaving.node}
                </FadingOut>
            )}
        </View>
    );
}

function FadingOut({ children, onDone }: { children: ReactNode; onDone: () => void }) {
    const opacity = useSharedValue(1);
    const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
    useOnMount(() => {
        opacity.set(
            withTiming(
                0,
                { duration: DISSOLVE_MS, easing: EASE_DISSOLVE, reduceMotion: ReduceMotion.System },
                (finished) => {
                    // A newer swap unmounts this layer mid-fade; clearing then would drop the newer layer instead.
                    if (finished) {
                        scheduleOnRN(onDone);
                    }
                }
            )
        );
        return undefined;
    });
    return (
        <Animated.View
            accessibilityElementsHidden
            className="items-center justify-center"
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, style]}
        >
            {children}
        </Animated.View>
    );
}
