import { View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withDelay, withTiming } from "react-native-reanimated";

import { OutlayrMark } from "@/components/outlayr-mark";
import { Text } from "@/components/text";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

const CURVE = Easing.bezier(0.3, 0.9, 0.3, 1);
export const STACK_MOVE = { duration: 380, easing: CURVE, reduceMotion: ReduceMotion.System } as const;
const STACK_FADE = { duration: 300, easing: CURVE, reduceMotion: ReduceMotion.System } as const;
/** The next notice speaks once the one in front has gone, so their words never cross. */
const WORDS_WAIT = 130;
const WORDS_IN = { duration: 180, easing: CURVE, reduceMotion: ReduceMotion.System } as const;
const WORDS_OUT = { duration: WORDS_WAIT, easing: CURVE, reduceMotion: ReduceMotion.System } as const;

/** Each notice behind the front one sits this much lower and smaller, and the fourth is out of sight. */
const STEP_Y = 13;
const STEP_SCALE = 0.055;
const VISIBLE = 3;
const AWAY_Y = -26;
const AWAY_SCALE = 0.94;

const SHADOW = { boxShadow: "0 4px 16px rgba(23, 21, 15, 0.12)" } as const;
/** The app icon's own colours, which no theme changes. */
const ICON_GROUND = "#ffffff";
const ICON_INK = "#17150f";

export interface StackNotice {
    body: string;
    id: string;
    on: boolean;
    time?: string;
    title: string;
}

function place(depth: number) {
    if (depth < 0) {
        return { opacity: 0, scale: AWAY_SCALE, y: AWAY_Y };
    }
    const step = Math.min(depth, VISIBLE);
    return { opacity: depth < VISIBLE ? 1 : 0, scale: 1 - step * STEP_SCALE, y: step * STEP_Y };
}

function NoticeCard({ depth, notice }: { depth: number; notice: StackNotice }) {
    const largeText = useAccessibilityTextSize();
    const { opacity, scale, y } = place(depth);
    // Timed from wherever the notice is, so a switch flipped back mid-way turns it around in place.
    const cardStyle = useAnimatedStyle(() => ({
        opacity: withTiming(opacity, STACK_FADE),
        transform: [{ translateY: withTiming(y, STACK_MOVE) }, { scale: withTiming(scale, STACK_MOVE) }],
    }));
    // Only the edge of a notice shows behind another, and half a line of text there reads as a mistake.
    const wordsStyle = useAnimatedStyle(() => ({
        opacity:
            depth === 0
                ? withDelay(WORDS_WAIT, withTiming(1, WORDS_IN), ReduceMotion.System)
                : withTiming(0, WORDS_OUT),
    }));
    const time = notice.time ? (
        <Text className="text-footnote text-muted" maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}>
            {notice.time}
        </Text>
    ) : null;
    return (
        <Animated.View
            className="bg-settings-card justify-center rounded-[18px] px-3 py-2.5"
            // All are laid out in one spot, so the row is as tall as the tallest and the rest stretch to it.
            style={[SHADOW, { borderCurve: "continuous", marginRight: "-100%", width: "100%" }, cardStyle]}
        >
            <Animated.View className="flex-row items-center gap-2.5" style={wordsStyle}>
                <View
                    className="size-8.5 items-center justify-center rounded-[9px]"
                    style={{ backgroundColor: ICON_GROUND, borderCurve: "continuous" }}
                >
                    <OutlayrMark color={ICON_INK} size={24} />
                </View>
                <View className="flex-1">
                    <View className="flex-row items-baseline gap-2">
                        <Text
                            className="text-caption text-foreground font-sans-bold flex-1"
                            maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                        >
                            {notice.title}
                        </Text>
                        {largeText ? null : time}
                    </View>
                    <Text className="text-footnote text-muted" maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}>
                        {notice.body}
                    </Text>
                    {largeText ? time : null}
                </View>
            </Animated.View>
        </Animated.View>
    );
}

/** A picture of the notices that are on, the first in front. All stay mounted, so one can leave and come back. */
export function NoticeStack({ notices }: { notices: readonly StackNotice[] }) {
    const active = notices.filter((notice) => notice.on);
    return (
        <View
            accessibilityElementsHidden
            className="-mx-1 flex-row"
            importantForAccessibility="no-hide-descendants"
            style={{ paddingBottom: STEP_Y * (VISIBLE - 1) }}
        >
            {notices.toReversed().map((notice) => (
                <NoticeCard depth={active.indexOf(notice)} key={notice.id} notice={notice} />
            ))}
        </View>
    );
}
