import { createContext, use, useState } from "react";
import type { ReactNode } from "react";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { useOnMount } from "@/lib/lifecycle";
import { DISSOLVE_MS } from "@/theme/motion";

// `entering` would be a layout animation, and on Android one of those makes the list lose the move of a row.
const ARRIVE = {
    animationDuration: DISSOLVE_MS,
    animationName: { from: { opacity: 0 }, to: { opacity: 1 } },
    animationTimingFunction: "ease-out",
} as const;

/** The rows this chat has already shown. The list mounts a row again when it scrolls back, and that is no arrival. */
export const ShownRowsContext = createContext<Set<string>>(new Set());

export function ArrivingRow({ children, id }: { children: ReactNode; id: string }) {
    const shown = use(ShownRowsContext);
    const reducedMotion = useReducedMotion();
    const [fresh] = useState(() => !shown.has(id));
    useOnMount(() => {
        shown.add(id);
        return undefined;
    });
    return <Animated.View style={fresh && !reducedMotion ? ARRIVE : undefined}>{children}</Animated.View>;
}

/** Fades in what replaces a value already on screen. What a row mounts with is simply there. */
export function Arriving({ children, className, value }: { children: ReactNode; className?: string; value: string }) {
    const reducedMotion = useReducedMotion();
    const [mountedWith] = useState(value);
    return (
        <Animated.View
            className={className}
            key={value}
            style={value === mountedWith || reducedMotion ? undefined : ARRIVE}
        >
            {children}
        </Animated.View>
    );
}
