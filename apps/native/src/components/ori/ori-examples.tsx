import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { Text } from "@/components/text";
import { useColors } from "@/theme/use-colors";

import { QUICK_IN } from "./ori-stage";

interface OriExamplesProps {
    examples: readonly string[];
    /** Where each row ends. */
    onMeasure?: (index: number, bottom: number) => void;
    onPick: (text: string) => void;
}

export function OriExamples({ examples, onMeasure, onPick }: OriExamplesProps) {
    const colors = useColors();
    return (
        <View>
            {examples.map((example, index) => (
                <View
                    key={`${index}:${example}`}
                    onLayout={
                        onMeasure === undefined
                            ? undefined
                            : ({ nativeEvent: { layout } }) => onMeasure(index, layout.y + layout.height)
                    }
                    // Read before the first paint too, or Ori goes to a middle place the examples then push her out of.
                    ref={
                        onMeasure === undefined
                            ? undefined
                            : (row) => row?.measure((_x, top, _width, height) => onMeasure(index, top + height))
                    }
                >
                    {index === 0 ? null : <View className="bg-border h-px" />}
                    <Pressable
                        accessibilityLabel={example}
                        accessibilityRole="button"
                        className="min-h-[52px] flex-row items-center gap-3 py-2.5 active:opacity-60"
                        onPress={() => onPick(example)}
                    >
                        <Text className="font-sans-medium text-foreground text-callout flex-1">{example}</Text>
                        <HugeiconsIcon color={colors.tint} icon={ArrowUpRight01Icon} size={18} strokeWidth={2.2} />
                    </Pressable>
                </View>
            ))}
        </View>
    );
}

/** Only the first ones that fit whole: the keyboard, a small phone and large text each leave less room. */
export function FittingExamples({ examples, onPick, room }: OriExamplesProps & { room: number }) {
    const [bottoms, setBottoms] = useState<Readonly<Record<number, number>>>({});
    const fitting = examples.filter((_, index) => (bottoms[index] ?? Infinity) <= room);
    return (
        <View>
            <View
                accessibilityElementsHidden
                className="absolute inset-x-0 top-0 opacity-0"
                importantForAccessibility="no-hide-descendants"
                pointerEvents="none"
            >
                <OriExamples
                    examples={examples}
                    onMeasure={(index, bottom) =>
                        setBottoms((known) => (known[index] === bottom ? known : { ...known, [index]: bottom }))
                    }
                    onPick={onPick}
                />
            </View>
            {fitting.length === 0 ? null : (
                <Animated.View className="pb-4" entering={QUICK_IN}>
                    <OriExamples examples={fitting} onPick={onPick} />
                </Animated.View>
            )}
        </View>
    );
}
