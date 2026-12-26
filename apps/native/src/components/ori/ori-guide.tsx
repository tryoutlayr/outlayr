import { View } from "react-native";

import { Text } from "@/components/text";
import { stepParts } from "@/domain/ori-guide";
import type { OriGuide as Guide } from "@/domain/ori-guide";
import { LARGEST_TITLE_FONT_SCALE, useCappedLineHeight } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";

import { OriExamples } from "./ori-examples";

/** How to do it by hand, and what to say for Ori to do it instead. */
export function OriGuide({ guide, onExample }: { guide: Guide; onExample: (text: string) => void }) {
    const t = useTranslation();
    const { note, steps, tell, title } = guide;
    const example = tell === null || tell === "photo" ? null : tell.example;
    const lineHeight = useCappedLineHeight(27, LARGEST_TITLE_FONT_SCALE);
    return (
        <View className="gap-5">
            <Text
                accessibilityRole="header"
                className="font-sans-bold text-foreground text-[22px] tracking-[-0.4px]"
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                style={{ lineHeight }}
            >
                {t(title)}
            </Text>
            {note === undefined ? null : <Text className="text-foreground text-body leading-snug">{t(note)}</Text>}
            {steps.map((step, index) => {
                const parts = stepParts(step, t);
                return (
                    <View
                        accessibilityLabel={`${index + 1}. ${parts.map(({ text }) => text).join("")}`}
                        accessible
                        className="flex-row gap-3"
                        key={step.key}
                    >
                        <Text className="font-sans-bold text-tint text-body min-w-6 leading-snug tabular-nums">
                            {index + 1}
                        </Text>
                        <Text className="text-foreground text-body flex-1 leading-snug">
                            {parts.map(({ bold, text }) =>
                                bold ? (
                                    // With a size of its own, Android cuts off the last line's descenders.
                                    <Text className="font-sans-bold" key={text}>
                                        {text}
                                    </Text>
                                ) : (
                                    text
                                )
                            )}
                        </Text>
                    </View>
                );
            })}
            {example === null ? null : (
                <View className="border-border border-t pt-5">
                    <Text className="font-sans-bold text-foreground text-body">{t("guide.here.title")}</Text>
                    <Text className="text-foreground text-body pt-1 pb-2">{t("guide.here.body")}</Text>
                    <OriExamples examples={[t(example.key, example.params)]} onPick={onExample} />
                </View>
            )}
        </View>
    );
}
