import { useSyncExternalStore } from "react";

import { useChartMotion } from "@/lib/chart-motion";

const FALLBACK_DURATION = 200;
const DURATION_TOKEN = "--duration-app-dissolve";

const noSubscribe = () => () => undefined;

const readDuration = () => {
    const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(DURATION_TOKEN));
    return Number.isFinite(value) ? value : FALLBACK_DURATION;
};

/** Recharts draws in once at the app's dissolve duration, and stays still with reduced motion or charts off. */
export function usePlotMotion() {
    const motion = useChartMotion();
    const animated = motion.animationDuration !== 0;
    const token = useSyncExternalStore(noSubscribe, readDuration, () => FALLBACK_DURATION);
    return { animated, duration: animated ? token : 0 };
}
