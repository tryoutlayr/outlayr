import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { LayoutChangeEvent, ViewInstance } from "react-native";
import { View } from "react-native";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useMirror } from "@/lib/lifecycle";
import { DISSOLVE_MS, SPRING } from "@/theme/motion";

import { useLogScrollSettled } from "../log-scroll";

interface LogUnfoldProps<Stage extends string> {
    /** The Log is not what is on screen, so nobody sees a change of height. */
    away: boolean;
    children: (stage: Stage) => ReactNode;
    /** What is inside, or null to close. */
    stage: Stage | null;
    /** Where the Log starts being visible, in window points. */
    top: number;
}

/**
 * Opens, resizes and closes around its content, so what is below travels with it. Content there at mount is still.
 * Scrolled out of sight it keeps its height, since a change there would move the entries being read.
 */
export function LogUnfold<Stage extends string>({ away, children, stage, top }: LogUnfoldProps<Stage>) {
    const frame = useRef<ViewInstance>(null);
    const [kept, setKept] = useState(stage);
    const [still, setStill] = useState(stage !== null);
    if (still && stage !== kept) {
        setStill(false);
    }
    if (stage !== null && stage !== kept) {
        setKept(stage);
    }
    // Null until the first measure of content that was there at mount, which lays out at its own height.
    const height = useSharedValue<number | null>(stage === null ? 0 : null);
    const style = useAnimatedStyle(() => {
        const now = height.get();
        return now === null ? {} : { height: now };
    });
    const wanted = useRef<number | null>(null);

    const settle = () => {
        if (wanted.current === null) {
            return;
        }
        if (away) {
            height.set(wanted.current);
            wanted.current = null;
            if (stage === null) {
                setKept(null);
            }
            return;
        }
        frame.current?.measureInWindow((_x, y, _width, tall) => {
            const next = wanted.current;
            if (next === null) {
                return;
            }
            if (y + tall < top) {
                if (next === 0) {
                    setKept(null);
                }
                return;
            }
            wanted.current = null;
            height.set(
                withSpring(next, SPRING.gentle, (finished) => {
                    if (finished && next === 0) {
                        scheduleOnRN(setKept, null);
                    }
                })
            );
        });
    };
    const resize = (next: number) => {
        wanted.current = next;
        settle();
    };

    useLogScrollSettled(settle);
    useMirror([away], () => {
        settle();
        return undefined;
    });
    useMirror([stage === null], ([closing]) => {
        if (closing && kept !== null) {
            resize(0);
        }
        return undefined;
    });

    const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
        if (stage === null) {
            return;
        }
        if (height.get() === null) {
            height.set(layout.height);
        } else {
            resize(layout.height);
        }
    };

    return (
        <View
            accessibilityElementsHidden={stage === null}
            collapsable={false}
            importantForAccessibility={stage === null ? "no-hide-descendants" : "auto"}
            pointerEvents={stage === null ? "none" : "auto"}
            ref={frame}
        >
            <Animated.View className="overflow-hidden" style={style}>
                {kept === null ? null : (
                    // In the flow, the animated height would cap what this measures: nothing would open from zero.
                    <View className={still ? undefined : "absolute inset-x-0 top-0"} onLayout={measure}>
                        <Animated.View
                            entering={still ? undefined : FadeIn.duration(DISSOLVE_MS)}
                            exiting={FadeOut.duration(DISSOLVE_MS)}
                            key={kept}
                        >
                            {children(kept)}
                        </Animated.View>
                    </View>
                )}
            </Animated.View>
        </View>
    );
}
