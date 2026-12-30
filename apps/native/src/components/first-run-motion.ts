import { Keyframe, ReduceMotion } from "react-native-reanimated";

import { EASE_OUT } from "@/theme/motion";

export const FADE_MS = 200;

const RISE = 6;
const RISE_MS = 350;
const RISE_START_MS = 100;
const RISE_STEP_MS = 55;
const RISE_ORDER_CAP = 8;
const DOCK_DELAY_MS = 220;
const DOCK_MS = 320;

/** A hop's quick rise; it lands on `SPRING.settle`. */
export const HOP = { upMs: 140, upPx: 9 } as const;

/**
 * A step's parts rise in order; reduced motion keeps the fade and drops the travel. None while the steps are
 * being put back: the person already saw them arrive.
 */
export function riseEntering(order: number, reduced: boolean, reopening: boolean) {
    if (reopening) {
        return undefined;
    }
    const delayMs = RISE_START_MS + Math.min(Math.max(order, 0), RISE_ORDER_CAP) * RISE_STEP_MS;
    if (reduced) {
        return new Keyframe({ 0: { opacity: 0 }, 100: { opacity: 1 } })
            .duration(FADE_MS)
            .reduceMotion(ReduceMotion.System);
    }
    return new Keyframe({
        0: { opacity: 0, transform: [{ translateY: RISE }] },
        100: { easing: EASE_OUT, opacity: 1, transform: [{ translateY: 0 }] },
    })
        .duration(RISE_MS)
        .delay(delayMs)
        .reduceMotion(ReduceMotion.System);
}

/** The dock only fades: moving the button under the thumb is the one thing it must never do. */
export function dockEntering(reduced: boolean, cover: boolean, reopening: boolean) {
    if (!cover || reopening) {
        return undefined;
    }
    return new Keyframe({ 0: { opacity: 0 }, 100: { easing: EASE_OUT, opacity: 1 } })
        .duration(reduced ? FADE_MS : DOCK_MS)
        .delay(reduced ? 0 : DOCK_DELAY_MS)
        .reduceMotion(ReduceMotion.System);
}
