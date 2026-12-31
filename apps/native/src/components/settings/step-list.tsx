import type { ReactNode } from "react";
import { View } from "react-native";

import { Text } from "@/components/text";
import { LARGEST_TITLE_FONT_SCALE, useTitleLineHeight } from "@/hooks/use-accessibility-text-size";

export interface StepListProps {
    /** Words: a string, or `Text` when part of a step is styled. */
    steps: readonly ReactNode[];
}

/** Numbered instructions. Goes in a `SettingsCard`. */
export function StepList({ steps }: StepListProps) {
    const lineHeight = useTitleLineHeight(16);
    return (
        <View className="py-2">
            {steps.map((step, index) => (
                <View className="flex-row items-start gap-3 py-2" key={index}>
                    <View className="bg-border min-h-[22px] min-w-[22px] items-center justify-center rounded-full px-1">
                        <Text
                            className="text-label font-sans-bold text-foreground"
                            maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                            style={{ lineHeight }}
                        >
                            {index + 1}
                        </Text>
                    </View>
                    <Text className="text-subtitle text-foreground flex-1">{step}</Text>
                </View>
            ))}
        </View>
    );
}
