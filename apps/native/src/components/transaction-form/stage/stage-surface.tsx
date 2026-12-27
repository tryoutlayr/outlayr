import type { ReactNode } from "react";
import { createContext, use } from "react";
import { useWindowDimensions, View } from "react-native";
import type { LayoutChangeEvent, ViewStyle } from "react-native";
import Animated, { useSharedValue, withSpring } from "react-native-reanimated";
import type { EntryAnimationsValues, LayoutAnimation } from "react-native-reanimated";

import { cn } from "@/components/tw";
import { SPRING } from "@/theme/motion";

/** How the stage's surface arrives. Null outside the form, where a stage never takes its room. */
export const StageRiseContext = createContext<((values: EntryAnimationsValues) => LayoutAnimation) | null>(null);

/**
 * The stage rising over the form and coming back down. The surface remounts at each end and travels from where the one
 * it replaces stood, so nothing is measured ahead and the step it lands on can be any height.
 */
export function useStageRise(full: boolean, fullTop: number) {
    const restTop = useSharedValue(0);
    const raised = useSharedValue(false);

    const entering = ({ targetGlobalOriginY }: EntryAnimationsValues) => {
        "worklet";
        // Measured from the nearest native parent, which is the surface's own container once that stops flattening.
        const docked = !full && targetGlobalOriginY > 0 ? targetGlobalOriginY : restTop.get();
        // Zero when the form opens with the stage already up: there is nowhere it came from.
        const travel = docked === 0 || full === raised.get() ? 0 : docked - fullTop;
        const from = full ? travel : -travel;
        raised.set(full);
        return {
            animations: { transform: [{ translateY: from === 0 ? 0 : withSpring(0, SPRING.gentle) }] },
            initialValues: { transform: [{ translateY: from }] },
        };
    };

    const onLayout = (event: LayoutChangeEvent) => {
        if (!full) {
            restTop.set(event.nativeEvent.layout.y);
        }
    };

    return { entering, onLayout };
}

interface StageSurfaceProps {
    /** The top edge and its padding. */
    className: string | undefined;
    children: ReactNode;
    /** Null while the stage floats, with no surface of its own. */
    fill: string | null;
    fills: boolean;
    footer: ReactNode;
    footerStyle: ViewStyle;
    gutter: string;
    /** Android only, see `TransactionStage`. */
    grow?: boolean;
}

/** The pinned stage: a surface that can rise over the form, and a button under it that never moves. */
export function StageSurface({
    children,
    className,
    fill,
    fills,
    footer,
    footerStyle,
    grow = false,
    gutter,
}: StageSurfaceProps) {
    const rise = use(StageRiseContext) ?? undefined;
    const { height } = useWindowDimensions();
    const room = cn(grow && "grow", fills && "flex-1");
    return (
        <View className={room}>
            <Animated.View className={cn(className, gutter, fill, room)} entering={rise} key={fills ? "full" : "rest"}>
                {children}
                {/* Coming down, the surface is shorter than the way it still has to go. Placed from the bottom: Yoga
                takes the padding off before it resolves a percentage, so top-full would cover the last row. */}
                {fill === null ? null : (
                    <View
                        className={cn("absolute right-0 left-0", fill)}
                        pointerEvents="none"
                        style={{ bottom: -height, height }}
                    />
                )}
            </Animated.View>
            <View className={cn(gutter, fill)} style={footerStyle}>
                {footer}
            </View>
        </View>
    );
}
