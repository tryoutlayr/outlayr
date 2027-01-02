import type { ReactNode } from "react";
import { Platform } from "react-native";
import { LayoutAnimationConfig, useReducedMotion } from "react-native-reanimated";

// SAFETY: Reanimated does not export this context. Metro loads the library from `src`, and these are that file's types.
const { SkipEnteringContext } =
    require("react-native-reanimated/src/component/LayoutAnimationConfig") as typeof import("react-native-reanimated/lib/typescript/component/LayoutAnimationConfig");

const STILL = { current: true };

// A config with `skipEntering` only skips while it mounts, and would switch later entrances inside it back on.
const renderConfig = LayoutAnimationConfig.prototype.render;
LayoutAnimationConfig.contextType = SkipEnteringContext;
LayoutAnimationConfig.prototype.render = function render(this: LayoutAnimationConfig) {
    return this.context === STILL ? this.getMaybeWrappedChildren() : renderConfig.call(this);
};

/**
 * With Android's animations off, an entrance has one frame. Reanimated can lose it and leave the view invisible for
 * good (software-mansion/react-native-reanimated#12083), so views in here stand from the start instead.
 */
export function StillEntrances({ children }: { children: ReactNode }) {
    const reduced = useReducedMotion();
    if (Platform.OS !== "android" || !reduced) {
        return children;
    }
    return <SkipEnteringContext value={STILL}>{children}</SkipEnteringContext>;
}
