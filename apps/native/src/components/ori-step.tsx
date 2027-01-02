import { Pressable, View } from "react-native";

import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

import { Ori } from "./ori";
import type { OriPose } from "./ori";
import { Text } from "./text";

const ORI_SIZE = 52;
const SERIF = "InstrumentSerif_400Regular";

/** One number per pose: Ori hops when it changes, and not when only the figures in the sentence do. */
const HOPS = { happy: 0, idea: 1, point: 2 } as const satisfies Partial<Record<OriPose, number>>;

interface OriStepProps {
    className?: string;
    /** Keeps its place, so hiding it for a moment neither moves the page nor replays Ori's entrance. */
    concealed?: boolean;
    /** `words` is the part of `sentence` drawn as the link; the whole row takes the tap. */
    link?: { onPress: () => void; words: string };
    pose: keyof typeof HOPS;
    sentence: string;
}

/** Ori beside the one thing to know or do next. One per screen. */
export function OriStep({ className, concealed = false, link, pose, sentence }: OriStepProps) {
    const stacked = useAccessibilityTextSize();
    const from = link ? sentence.indexOf(link.words) : -1;
    const row = (
        <View className={stacked ? "items-start gap-2" : "flex-row items-center gap-3.5"}>
            <View pointerEvents="none">
                <Ori hop={HOPS[pose]} pose={pose} size={ORI_SIZE} />
            </View>
            <Text
                className={
                    stacked
                        ? "text-foreground text-title leading-snug"
                        : "text-foreground text-title flex-1 leading-snug"
                }
                // Not a `font-serif` class: uniwind's theme already ships a `--font-serif`, and its generic stack wins.
                style={{ fontFamily: SERIF }}
            >
                {link && from >= 0 ? (
                    <>
                        {sentence.slice(0, from)}
                        <Text className="underline" style={{ fontFamily: SERIF }}>
                            {link.words}
                        </Text>
                        {sentence.slice(from + link.words.length)}
                    </>
                ) : (
                    sentence
                )}
            </Text>
        </View>
    );
    return (
        <View
            accessibilityElementsHidden={concealed}
            className={className}
            importantForAccessibility={concealed ? "no-hide-descendants" : "auto"}
            pointerEvents={concealed ? "none" : "auto"}
            style={{ opacity: concealed ? 0 : 1 }}
        >
            {link ? (
                <Pressable
                    accessibilityLabel={sentence}
                    accessibilityRole="button"
                    className="active:opacity-60"
                    onPress={link.onPress}
                >
                    {row}
                </Pressable>
            ) : (
                row
            )}
        </View>
    );
}
