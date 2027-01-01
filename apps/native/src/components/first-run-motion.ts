import type { CSSAnimationProperties } from "react-native-reanimated";

import { EASE_OUT_CSS } from "@/theme/motion";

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

/** A step's parts rise in order. */
export function riseMotion(order: number) {
    return {
        animationDelay: RISE_START_MS + Math.min(Math.max(order, 0), RISE_ORDER_CAP) * RISE_STEP_MS,
        animationDuration: RISE_MS,
        animationFillMode: "backwards",
        animationName: {
            from: { opacity: 0, transform: [{ translateY: RISE }] },
            to: { opacity: 1, transform: [{ translateY: 0 }] },
        },
        animationTimingFunction: EASE_OUT_CSS,
    } satisfies CSSAnimationProperties;
}

/** The dock only fades: moving the button under the thumb is the one thing it must never do. */
export const DOCK_MOTION = {
    animationDelay: DOCK_DELAY_MS,
    animationDuration: DOCK_MS,
    animationFillMode: "backwards",
    animationName: { from: { opacity: 0 }, to: { opacity: 1 } },
    animationTimingFunction: EASE_OUT_CSS,
} satisfies CSSAnimationProperties;
