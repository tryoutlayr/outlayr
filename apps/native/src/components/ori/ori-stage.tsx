import { createContext, useContext, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { View } from "react-native";
import Animated, {
    FadeIn,
    FadeOut,
    LayoutAnimationConfig,
    ReduceMotion,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useOriAtlas } from "@/components/voice/ori-atlas";
import { OriVoice } from "@/components/voice/ori-voice";
import type { OriState } from "@/components/voice/ori-voice";
import { useLayoutMirror } from "@/lib/lifecycle";
import { DISSOLVE_MS, SPRING } from "@/theme/motion";

type Node = ComponentRef<typeof View>;

/** Ori is drawn once at this size and scaled into each slot, so she travels instead of remounting. */
const ORI_SIZE = 56;
/** Where Ori stands. Plain object: none of it renders. */
function createStage({ scale, x, y }: Record<"scale" | "x" | "y", SharedValue<number>>) {
    let root: Node | null = null;
    let slot: { node: Node; size: number } | null = null;
    let drawn = false;
    let placed: { scale: number; x: number; y: number } | null = null;

    /** Called for every layout around the slot too, since the slot's own `onLayout` misses a move of its parent. */
    const measure = () => {
        if (!drawn || slot === null || root === null) {
            return;
        }
        const { node, size } = slot;
        node.measureLayout(root, (left, top) => {
            const next = { scale: size / ORI_SIZE, x: left - (ORI_SIZE - size) / 2, y: top - (ORI_SIZE - size) / 2 };
            if (placed !== null && placed.x === next.x && placed.y === next.y && placed.scale === next.scale) {
                return;
            }
            const first = placed === null;
            placed = next;
            if (first) {
                x.set(next.x);
                y.set(next.y);
                scale.set(next.scale);
                return;
            }
            x.set(withSpring(next.x, SPRING.gentle));
            y.set(withSpring(next.y, SPRING.gentle));
            scale.set(withSpring(next.scale, SPRING.gentle));
        });
    };

    return {
        holdRoot: (node: Node | null) => {
            root = node;
        },
        holdSlot: (size: number) => (node: Node | null) => {
            if (node === null) {
                return undefined;
            }
            slot = { node, size };
            return () => {
                if (slot?.node === node) {
                    slot = null;
                }
            };
        },
        measure,
        /** Placed once her frames are read: on Android, the render that brings them loses a place set before it. */
        start: () => {
            drawn = true;
            measure();
        },
    };
}

type Stage = ReturnType<typeof createStage>;

const StageContext = createContext<Stage | null>(null);

function useStage(): Stage {
    // The React Compiler passes over a hook whose only call is `use`.
    const stage = useContext(StageContext);
    if (stage === null) {
        throw new Error("Ori's parts render inside OriStage");
    }
    return stage;
}

export function OriStage({
    children,
    level,
    state,
}: {
    children: ReactNode;
    level: SharedValue<number>;
    state: OriState;
}) {
    const x = useSharedValue(0);
    const y = useSharedValue(0);
    // No size until she is placed. As an opacity set once, a render at that moment can lose it on Android and hide her.
    const scale = useSharedValue(0);
    const [stage] = useState(() => createStage({ scale, x, y }));
    const [holdRoot] = useState(() => stage.holdRoot);
    const canDraw = useOriAtlas() !== null;
    useLayoutMirror([canDraw], () => {
        if (canDraw) {
            stage.start();
        }
        return undefined;
    });

    const oriStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
    }));

    return (
        <StageContext value={stage}>
            <View className="flex-1" collapsable={false} onLayout={stage.measure} ref={holdRoot}>
                {/* The screen brings its first content in. A render during both can leave Android's half faded. */}
                <LayoutAnimationConfig skipEntering>{children}</LayoutAnimationConfig>
                <Animated.View pointerEvents="none" style={[{ left: 0, position: "absolute", top: 0 }, oriStyle]}>
                    <OriVoice level={level} size={ORI_SIZE} state={state} />
                </Animated.View>
            </View>
        </StageContext>
    );
}

export function useOriMeasure() {
    return useStage().measure;
}

/** An empty box Ori stands in. The one mounted last holds her. */
export function OriSlot({ size }: { size: number }) {
    const stage = useStage();
    const [hold] = useState(() => stage.holdSlot(size));
    return <View collapsable={false} onLayout={stage.measure} ref={hold} style={{ height: size, width: size }} />;
}

/**
 * Plain fades, so reduced motion keeps them. Skipped, Android can lose the last frame and leave the view invisible.
 */
export const QUICK_IN = FadeIn.duration(DISSOLVE_MS).reduceMotion(ReduceMotion.Never);
export const QUICK_OUT = FadeOut.duration(140).reduceMotion(ReduceMotion.Never);
/** Enters once what stood in its place has slid away. */
export const AFTER_SLIDE = FadeIn.delay(180).duration(DISSOLVE_MS).reduceMotion(ReduceMotion.Never);
