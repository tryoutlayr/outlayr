import { createContext, use, useContext, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { View } from "react-native";
import Animated, {
    FadeIn,
    FadeOut,
    LayoutAnimationConfig,
    ReduceMotion,
    interpolate,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useAddButtonSpot } from "@/components/floating-add-button";
import { Text } from "@/components/text";
import { useOriAtlas } from "@/components/voice/ori-atlas";
import { OriVoice } from "@/components/voice/ori-voice";
import type { OriState } from "@/components/voice/ori-voice";
import { quoteOrigin } from "@/domain/ori-words";
import type { TextLine } from "@/domain/ori-words";
import { LARGEST_STANDARD_FONT_SCALE, useCappedLineHeight } from "@/hooks/use-accessibility-text-size";
import type { VoiceQuote } from "@/lib/cloud-ai";
import { useLayoutMirror, useTimers } from "@/lib/lifecycle";
import { DISSOLVE_MS, EASE_DISSOLVE, SPRING } from "@/theme/motion";

type Node = ComponentRef<typeof View>;
type TextNode = ComponentRef<typeof Text>;
export type OriField = VoiceQuote["field"];

/** Ori is drawn once at this size and scaled into each slot, so she travels instead of remounting. */
const ORI_SIZE = 56;
/** The words are most of the way there before the value they became shows. */
const ARRIVE_MS = 240;

const ADD_BUTTON_SCALE = 0.45;
/** She is seen on the button before she leaves it, while the screen fades in around her. */
const LEAVE_MS = 220;
/** From leaving the button until she is close enough to her place that words under her no longer cross her. */
const LAND_MS = 340;

interface Spot {
    height: number;
    width: number;
    x: number;
    y: number;
}

interface LaidWords {
    lines: readonly TextLine[];
    text: string;
}

/** The + button, from the right and the bottom edge, since a sheet's top is not the window's. */
type Entrance = ReturnType<typeof useAddButtonSpot>;

/** Where Ori stands, and the measured ends of each word's trip. Plain object: none of it renders. */
function createStage({
    entrance,
    onLeave,
    scale,
    x,
    y,
}: Record<"scale" | "x" | "y", SharedValue<number>> & {
    entrance: Entrance | null;
    onLeave: () => void;
}) {
    const fields = new Map<OriField, Node>();
    let root: Node | null = null;
    let slot: { node: Node; size: number } | null = null;
    let wordsNode: TextNode | null = null;
    let words: LaidWords = { lines: [], text: "" };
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
            // Every layout around her asks again, which would cut her wait on the button short.
            if (placed !== null && placed.x === next.x && placed.y === next.y && placed.scale === next.scale) {
                return;
            }
            const first = placed === null;
            placed = next;
            if (first) {
                if (entrance === null) {
                    x.set(next.x);
                    y.set(next.y);
                    scale.set(next.scale);
                    return;
                }
                root?.measure((_left, _top, width, height) => {
                    x.set(width - entrance.right - ORI_SIZE / 2);
                    y.set(height - entrance.up() - ORI_SIZE / 2);
                    scale.set(ADD_BUTTON_SCALE);
                    onLeave();
                    x.set(withDelay(LEAVE_MS, withSpring(next.x, SPRING.gentle)));
                    y.set(withDelay(LEAVE_MS, withSpring(next.y, SPRING.gentle)));
                    scale.set(withDelay(LEAVE_MS, withSpring(next.scale, SPRING.gentle)));
                });
                return;
            }
            x.set(withSpring(next.x, SPRING.gentle));
            y.set(withSpring(next.y, SPRING.gentle));
            scale.set(withSpring(next.scale, SPRING.gentle));
        });
    };

    /** The trip each quoted word can make. Measured in a layout effect, where Fabric answers at once. */
    const flightsFor = (quotes: readonly VoiceQuote[]) => {
        const found: Flight[] = [];
        const base = root;
        if (base === null) {
            return found;
        }
        wordsNode?.measureLayout(base, (textX, textY) => {
            for (const { field, text } of quotes) {
                const origin = quoteOrigin(words.lines, words.text, text);
                const target = fields.get(field);
                if (origin !== null && target !== undefined) {
                    target.measureLayout(base, (left, top, width, height) => {
                        found.push({
                            field,
                            from: { ...origin, x: textX + origin.x, y: textY + origin.y },
                            text,
                            to: { height, width, x: left, y: top },
                        });
                    });
                }
            }
        });
        return found;
    };

    return {
        flightsFor,
        holdField: (field: OriField) => (node: Node | null) => {
            if (node === null) {
                return undefined;
            }
            fields.set(field, node);
            return () => {
                if (fields.get(field) === node) {
                    fields.delete(field);
                }
            };
        },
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
        holdWords: (node: TextNode | null) => {
            wordsNode = node;
        },
        layWords: (lines: readonly TextLine[], text: string) => {
            words = { lines, text };
        },
        measure,
        /** Her trip starts once she can be seen making it. */
        start: () => {
            drawn = true;
            measure();
        },
    };
}

type Stage = ReturnType<typeof createStage>;

const StageContext = createContext<Stage | null>(null);
const LandedContext = createContext(true);

interface Flying {
    /** 0 while spoken words are on their way to their fields, 1 once the fields own them. */
    arrival: SharedValue<number>;
    list: readonly Flight[];
    order: number | null;
    quotes: OriArrival["quotes"] | null;
}

const FlyingContext = createContext<Flying | null>(null);

function useStage(): Stage {
    // The React Compiler passes over a hook whose only call is `use`.
    const stage = useContext(StageContext);
    if (stage === null) {
        throw new Error("Ori's parts render inside OriStage");
    }
    return stage;
}

/** False while she is still on her way from the button. */
export const useOriLanded = () => useContext(LandedContext);

interface Flight {
    field: OriField;
    from: Spot;
    text: string;
    to: Spot;
}

function FlyingWords({ flight, progress }: { flight: Flight; progress: SharedValue<number> }) {
    const { from, text, to } = flight;
    const style = useAnimatedStyle(() => {
        const at = progress.get();
        return {
            opacity: interpolate(at, [0, 0.7, 1], [1, 1, 0], "clamp"),
            transform: [
                { translateX: interpolate(at, [0, 1], [from.x, to.x]) },
                { translateY: interpolate(at, [0, 1], [from.y, to.y + (to.height - from.height) / 2]) },
            ],
        };
    });
    return (
        <Animated.View style={[{ left: 0, position: "absolute", top: 0 }, style]}>
            <Text className="text-foreground font-sans-semibold text-title leading-snug" numberOfLines={1}>
                {text}
            </Text>
        </Animated.View>
    );
}

export interface OriArrival {
    order: number;
    quotes: readonly VoiceQuote[];
}

export function OriStage({
    arrival: arriving,
    children,
    fromAdd = false,
    level,
    state,
}: {
    /** The answer whose spoken words should fly into the card, or null while there is none. */
    arrival: OriArrival | null;
    children: ReactNode;
    /** She comes out of the + button that opened her. */
    fromAdd?: boolean;
    level: SharedValue<number>;
    state: OriState;
}) {
    const reducedMotion = useReducedMotion();
    const addButton = useAddButtonSpot();
    const [entrance] = useState((): Entrance | null => (fromAdd && !reducedMotion ? addButton : null));
    const arrival = useSharedValue(1);
    const progress = useSharedValue(0);
    const x = useSharedValue(0);
    const y = useSharedValue(0);
    // No size until she is placed. As an opacity set once, a render at that moment can lose it on Android and hide her.
    const scale = useSharedValue(0);
    const timers = useTimers();
    const [landed, setLanded] = useState(entrance === null);
    const [stage] = useState(() =>
        createStage({ entrance, onLeave: () => timers.after(LEAVE_MS + LAND_MS, () => setLanded(true)), scale, x, y })
    );
    const [holdRoot] = useState(() => stage.holdRoot);
    const [flying, setFlying] = useState<Flying>({ arrival, list: [], order: null, quotes: null });

    const canDraw = useOriAtlas() !== null;
    useLayoutMirror([canDraw], () => {
        if (canDraw) {
            stage.start();
        }
        return undefined;
    });

    const order = arriving?.order ?? null;
    useLayoutMirror([order], () => {
        // An answer shown again after an abandoned correction has already landed.
        if (arriving === null || reducedMotion || arriving.quotes === flying.quotes) {
            return undefined;
        }
        const { quotes } = arriving;
        const list = stage.flightsFor(quotes);
        if (list.length === 0) {
            return undefined;
        }
        arrival.set(0);
        progress.set(0);
        setFlying({ arrival, list, order, quotes });
        progress.set(withSpring(1, SPRING.gentle));
        arrival.set(withDelay(ARRIVE_MS, withTiming(1, { duration: DISSOLVE_MS, easing: EASE_DISSOLVE })));
        return undefined;
    });

    const oriStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
    }));

    return (
        <StageContext value={stage}>
            <FlyingContext value={flying}>
                <View className="flex-1" collapsable={false} onLayout={stage.measure} ref={holdRoot}>
                    {/* The screen brings its first content in. A render during both can leave Android's half faded. */}
                    <LayoutAnimationConfig skipEntering>
                        <LandedContext value={landed || !canDraw}>{children}</LandedContext>
                    </LayoutAnimationConfig>
                    <Animated.View pointerEvents="none" style={[{ left: 0, position: "absolute", top: 0 }, oriStyle]}>
                        <OriVoice level={level} size={ORI_SIZE} state={state} />
                    </Animated.View>
                    <View
                        accessibilityElementsHidden
                        className="absolute inset-0"
                        importantForAccessibility="no-hide-descendants"
                        pointerEvents="none"
                    >
                        {flying.order === order
                            ? flying.list.map((flight) => (
                                  <FlyingWords flight={flight} key={`${order}:${flight.field}`} progress={progress} />
                              ))
                            : null}
                    </View>
                </View>
            </FlyingContext>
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

/** The request in the header: where the flying words leave from. */
export function OriWords({ text }: { text: string }) {
    const stage = useStage();
    const [hold] = useState(() => stage.holdWords);
    const lineHeight = useCappedLineHeight(27.5, LARGEST_STANDARD_FONT_SCALE);
    return (
        <Text
            className="text-muted font-sans-medium text-title flex-1"
            // Their own words again; the answer under them needs the room.
            maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
            numberOfLines={2}
            onTextLayout={(event) => stage.layWords(event.nativeEvent.lines, text)}
            ref={hold}
            style={{ lineHeight }}
        >
            {text}
        </Text>
    );
}

/** A value on the card that a spoken word can land on. */
export function OriTarget({ children, field }: { children: ReactNode; field: OriField }) {
    const stage = useStage();
    const [hold] = useState(() => stage.holdField(field));
    const flying = use(FlyingContext);
    const landing = flying?.list.some((flight) => flight.field === field) === true ? flying.arrival : null;
    const style = useAnimatedStyle(() => ({ opacity: landing === null ? 1 : landing.get() }));
    return (
        <Animated.View style={[{ flexShrink: 1 }, style]}>
            <View collapsable={false} ref={hold}>
                {children}
            </View>
        </Animated.View>
    );
}

/**
 * Plain fades, so reduced motion keeps them. Skipped, Android can lose the last frame and leave the view invisible.
 */
export const QUICK_IN = FadeIn.duration(DISSOLVE_MS).reduceMotion(ReduceMotion.Never);
export const QUICK_OUT = FadeOut.duration(140).reduceMotion(ReduceMotion.Never);
/** Enters once what stood in its place has slid away. */
export const AFTER_SLIDE = FadeIn.delay(180).duration(DISSOLVE_MS).reduceMotion(ReduceMotion.Never);
/** Enters once the spoken words have landed. */
export const AFTER_ARRIVAL = FadeIn.delay(ARRIVE_MS + DISSOLVE_MS)
    .duration(DISSOLVE_MS)
    .reduceMotion(ReduceMotion.Never);
