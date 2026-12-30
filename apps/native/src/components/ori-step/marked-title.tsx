import { View } from "react-native";
import Animated, {
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withTiming,
} from "react-native-reanimated";

import { parseMarkedTitle } from "@/domain/marked-title";
import { useOnMount } from "@/lib/lifecycle";
import { useReopened } from "@/state/onboarding-reopen";
import { EASE_OUT } from "@/theme/motion";

import type { FirstRunTone } from "../first-run-parts";
import { Text } from "../text";
import { cn } from "../tw";

const DRAW_MS = 420;
const DRAW_DELAY_MS = 260;
// The words are 34pt already, so past this one long German word would no longer fit a phone's width.
const TITLE_FONT_SCALE = 1.15;

const wordsOf = (text: string) => text.split(" ").filter((word) => word !== "");

interface MarkedTitleProps {
    className?: string;
    compact?: boolean;
    title: string;
    tone: FirstRunTone;
}

/**
 * Laid out word by word: a nested Text's background can't have round corners or be drawn in, and one box around the
 * phrase would break onto its own line.
 */
export function MarkedTitle({ className, compact = false, title, tone }: MarkedTitleProps) {
    const reduced = useReducedMotion();
    const { after, before, marked } = parseMarkedTitle(title);
    const reopened = useReopened();
    const draw = useSharedValue(reduced || reopened ? 1 : 0);
    useOnMount(() => {
        if (!reduced && !reopened) {
            draw.set(withDelay(DRAW_DELAY_MS, withTiming(1, { duration: DRAW_MS, easing: EASE_OUT })));
        }
    });
    const markStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: draw.get() }] }));
    const size = compact ? "text-[28px] leading-[34px]" : "text-[34px] leading-[40px]";
    const ink = tone === "brand" ? "text-fr-on-brand" : "text-fr-ink";
    const word = (text: string, key: string) => (
        <Text
            className={cn("font-sans-bold tracking-[-0.6px]", size, ink)}
            key={key}
            maxFontSizeMultiplier={TITLE_FONT_SCALE}
        >
            {text}
        </Text>
    );
    return (
        <View
            accessibilityLabel={[before, marked, after].filter((part) => part !== "").join(" ")}
            accessibilityRole="header"
            accessible
            className={cn("flex-row flex-wrap items-center gap-x-2.5 gap-y-0.5", className)}
        >
            {wordsOf(before).map((text, index) => word(text, `before-${index}`))}
            {marked === "" ? null : (
                <View className="-mx-1 max-w-full px-1.5">
                    <Animated.View
                        className="bg-fr-marker absolute inset-x-0 inset-y-0 rounded-[10px]"
                        style={[{ transformOrigin: "left" }, markStyle]}
                    />
                    <Text
                        className={cn("font-sans-bold text-fr-brand-ink tracking-[-0.6px]", size)}
                        maxFontSizeMultiplier={TITLE_FONT_SCALE}
                    >
                        {marked}
                    </Text>
                </View>
            )}
            {wordsOf(after).map((text, index) => word(text, `after-${index}`))}
        </View>
    );
}
