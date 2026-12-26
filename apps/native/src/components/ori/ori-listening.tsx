import { View } from "react-native";
import Animated, { useReducedMotion, withSpring, withTiming } from "react-native-reanimated";

import { Text } from "@/components/text";
import { liveWords } from "@/domain/ori-words";
import { LARGEST_TITLE_FONT_SCALE, useCappedLineHeight } from "@/hooks/use-accessibility-text-size";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import type { TranslatableKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { DISSOLVE_MS, SPRING } from "@/theme/motion";

import { OriSlot, QUICK_IN, QUICK_OUT, useOriMeasure } from "./ori-stage";

const TITLE_KEY: Partial<Record<VoicePhase["kind"], TranslatableKey>> = {
    idle: "voice.idle.title",
    starting: "voice.state.starting",
};

const WORD_RISE = 6;
const LIVE_WORDS = 18;

function riseIn() {
    "worklet";
    return {
        animations: {
            opacity: withTiming(1, { duration: DISSOLVE_MS }),
            transform: [{ translateY: withSpring(0, SPRING.snappy) }],
        },
        initialValues: { opacity: 0, transform: [{ translateY: WORD_RISE }] },
    };
}

/** Each new word rises into place; words already heard stay still. */
export function OriLiveWords({ partial }: { partial: string }) {
    const reducedMotion = useReducedMotion();
    const lineHeight = useCappedLineHeight(34, LARGEST_TITLE_FONT_SCALE);
    return (
        <View
            accessibilityLabel={partial}
            accessible
            className="flex-row flex-wrap items-baseline justify-center gap-x-1.5"
        >
            {liveWords(partial, LIVE_WORDS).map(({ key, word }) => (
                <Animated.View entering={reducedMotion ? QUICK_IN : riseIn} key={key}>
                    <Text
                        className="font-sans-bold text-foreground text-[26px] tracking-[-0.5px]"
                        maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                        style={{ lineHeight }}
                    >
                        {word}
                    </Text>
                </Animated.View>
            ))}
        </View>
    );
}

export function OriListening({ partial, phase }: { partial: string; phase: VoicePhase["kind"] }) {
    const t = useTranslation();
    const measure = useOriMeasure();
    const lineHeight = useCappedLineHeight(42, LARGEST_TITLE_FONT_SCALE);
    const title = t(TITLE_KEY[phase] ?? "voice.listening.title");
    return (
        <View className="flex-1 items-center justify-center gap-3 px-6 py-6" onLayout={measure}>
            <OriSlot size={56} />
            {partial.trim() === "" ? (
                // Suggestions move this mid-fade, and Android can leave a fading view where it began.
                <View collapsable={false}>
                    <Animated.View entering={QUICK_IN} exiting={QUICK_OUT} key={title}>
                        <Text
                            className="font-sans-bold text-foreground text-center text-[36px] tracking-[-0.8px]"
                            maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                            style={{ lineHeight }}
                        >
                            {title}
                        </Text>
                    </Animated.View>
                </View>
            ) : (
                <OriLiveWords partial={partial} />
            )}
        </View>
    );
}
