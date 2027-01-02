import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { countBucket } from "@outlayr/money/count-bucket";
import { useIsFocused, useRouter } from "expo-router";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import Animated, {
    ReduceMotion,
    useAnimatedStyle,
    useSharedValue,
    withSequence,
    withSpring,
} from "react-native-reanimated";

import { Text } from "@/components/text";
import type { StreakDays } from "@/data/streak-days";
import type { Streak } from "@/domain/streak";
import { streakLabel } from "@/domain/streak";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { SPRING } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

const LIFT = 1.08;

/**
 * Springs once when the count goes up, and waits for the screen to be in view: most entries are saved over it. Held by
 * the Log, since the day's first entry mounts its header again. Null while the count is not being read.
 */
export function useCountLift(streakDays: StreakDays | null) {
    const count = streakDays?.streak.current ?? null;
    const focused = useIsFocused();
    const seen = useRef(count);
    const scale = useSharedValue(1);
    useMirror([focused, count], () => {
        if (!focused || count === null) {
            return;
        }
        if (seen.current !== null && count > seen.current) {
            scale.set(withSequence(ReduceMotion.System, withSpring(LIFT, SPRING.press), withSpring(1, SPRING.settle)));
        }
        seen.current = count;
    });
    return useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
}

/** "9-day streak", beside Today in the Log's day header. Opens the streak screen. */
export function LogStreakLink({ lift, streak }: { lift: ReturnType<typeof useCountLift>; streak: Streak }) {
    const t = useTranslation();
    const router = useRouter();
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const label = streakLabel(streak);
    if (label === null) {
        return null;
    }
    return (
        <>
            {largeText ? null : <View className="bg-border h-3.5 w-px" />}
            <Pressable
                accessibilityHint={t("streak.open")}
                accessibilityRole="button"
                className="shrink active:opacity-60"
                hitSlop={14}
                onPress={() => {
                    posthog?.capture("streak_opened", { current: countBucket(streak.current) });
                    router.push("/streak");
                }}
                testID="log-streak"
            >
                <Animated.View className="origin-left flex-row items-center gap-1" style={lift}>
                    <Text
                        className="text-income text-footnote font-sans-bold shrink tabular-nums"
                        numberOfLines={largeText ? undefined : 1}
                    >
                        {t(`streak.label.${label.kind}`, label)}
                    </Text>
                    <HugeiconsIcon color={colors.income} icon={ArrowRight01Icon} size={13} strokeWidth={2.4} />
                </Animated.View>
            </Pressable>
        </>
    );
}
