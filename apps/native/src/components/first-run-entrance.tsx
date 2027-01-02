import { useState } from "react";
import type { ComponentProps } from "react";
import Animated, { useReducedMotion } from "react-native-reanimated";
import type { CSSAnimationProperties } from "react-native-reanimated";

import { useReopened } from "@/state/onboarding-reopen";

interface EntranceProps extends Omit<ComponentProps<typeof Animated.View>, "entering"> {
    /** Read once, when the part mounts. */
    motion: CSSAnimationProperties | undefined;
}

/**
 * A part of a step as it arrives. Not `entering`: on Android a render that lands as that animation ends drops its last
 * frame, and after a stall the part stays invisible (reanimated#12053). This one rests visible.
 */
export function Entrance({ motion, style, ...view }: EntranceProps) {
    const reduced = useReducedMotion();
    const reopened = useReopened();
    const [arrival] = useState(reduced || reopened ? undefined : motion);
    return <Animated.View {...view} style={[style, arrival]} />;
}
