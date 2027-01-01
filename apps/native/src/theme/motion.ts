import { cubicBezier, Easing, ReduceMotion } from "react-native-reanimated";
import type { WithSpringConfig } from "react-native-reanimated";

interface PhysicalSpring {
    damping: number;
    mass: number;
    stiffness: number;
}

// Physical, not Reanimated's duration mode: that mode re-solves stiffness from the distance travelled, so a preset
// would feel different per gesture and no SwiftUI spring could match it.
export const SPRING = {
    /** Panels, sheets, things that fly into place. Critically damped: response 0.46s, no bounce. */
    gentle: { damping: 27.6, mass: 1, reduceMotion: ReduceMotion.System, stiffness: 190 },
    /** Scale under a finger: response 0.25s, damping fraction 0.7. */
    press: { damping: 35, mass: 1, reduceMotion: ReduceMotion.System, stiffness: 631 },
    /** Something landing or confirming, one small overshoot: response 0.4s, damping fraction 0.76. */
    settle: { damping: 24, mass: 1, reduceMotion: ReduceMotion.System, stiffness: 250 },
    /** Chips, toggles, small shifts: response 0.35s, damping fraction 0.84. */
    snappy: { damping: 30, mass: 1, reduceMotion: ReduceMotion.System, stiffness: 320 },
} as const satisfies Record<string, PhysicalSpring & WithSpringConfig>;

/** A preset as SwiftUI's `response` and `dampingFraction`, for a native view moving beside a Reanimated one. */
export function swiftUISpring({ damping, mass, stiffness }: PhysicalSpring) {
    return {
        dampingFraction: damping / (2 * Math.sqrt(stiffness * mass)),
        response: (2 * Math.PI) / Math.sqrt(stiffness / mass),
    };
}

/** Fast out, long settle: entrances, exits and anything that travels on a curve instead of a spring. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** `EASE_OUT` for a CSS animation or transition. */
export const EASE_OUT_CSS = cubicBezier(0.23, 1, 0.32, 1);

/** The web's `--ease-app-dissolve`, for opacity and colour changes. */
export const EASE_DISSOLVE = Easing.bezier(0.2, 0, 0, 1);

/** The web's `--duration-app-dissolve`. */
export const DISSOLVE_MS = 200;

/** How far a pressed button or row gives under the finger. */
export const PRESS_SCALE = 0.97;
