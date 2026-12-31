import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { View } from "react-native";
import Animated, {
    Extrapolation,
    interpolate,
    useAnimatedStyle,
    useDerivedValue,
    withSpring,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useArea } from "@/components/settings/area-context";
import { Text } from "@/components/text";
import { formatSpokenDay, weekdayColumn } from "@/domain/dates";
import { daysAroundToday } from "@/domain/period-range";
import type { StripDay } from "@/domain/period-range";
import { LARGEST_STANDARD_FONT_SCALE } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { SPRING } from "@/theme/motion";

const WEEK = 7;

interface WeekStripProps {
    nowMs: number;
    /** The first day of the week in view. */
    start: Date;
    zone: LedgerZone;
}

/** This week, which slides under its seven columns when its first day changes. The caption below it says the dates. */
export function WeekStrip({ nowMs, start, zone }: WeekStripProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const days = daysAroundToday(nowMs, zone);
    const { dayKey } = zonedCalendar(zone);
    const today = dayKey(nowMs);
    const first = days.findIndex(({ key }) => key === dayKey(start.getTime()));
    return (
        <View
            accessibilityLabel={`${t("common.today")}, ${formatSpokenDay(new Date(nowMs), language, zone)}`}
            accessible
            className="-mx-1.5 self-stretch"
        >
            {/* A new day counts its columns from another date, so it must not slide from where yesterday left them. */}
            <Days days={days} first={first} key={today} today={today} />
        </View>
    );
}

function Days({ days, first, today }: { days: readonly StripDay[]; first: number; today: string }) {
    const position = useDerivedValue(() => withSpring(first, SPRING.snappy), [first]);
    const count = days.length;
    const slide = useAnimatedStyle(() => ({ transform: [{ translateX: `${(-position.get() / count) * 100}%` }] }));
    return (
        <Animated.View className="flex-row" style={[{ width: `${(count / WEEK) * 100}%` }, slide]}>
            {days.map((day, index) => (
                <Day day={day} index={index} key={day.key} position={position} today={day.key === today} />
            ))}
        </Animated.View>
    );
}

interface DayProps {
    day: StripDay;
    index: number;
    position: SharedValue<number>;
    today: boolean;
}

function Day({ day, index, position, today }: DayProps) {
    const { ground, ink } = useArea();
    const { language } = useLanguage();
    const inWeek = useAnimatedStyle(() => ({
        opacity: interpolate(index - position.get(), [-1, 0, WEEK - 1, WEEK], [0, 1, 1, 0], Extrapolation.CLAMP),
    }));
    return (
        <Animated.View className="flex-1 items-center gap-1" style={inWeek}>
            <Text
                className="text-label font-sans-semibold"
                maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                style={{ color: ink }}
            >
                {weekdayColumn(day.weekday, language)}
            </Text>
            <View className="size-9 items-center justify-center rounded-full" style={today && { backgroundColor: ink }}>
                <Text
                    className="text-body font-sans-bold tabular-nums"
                    maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                    style={{ color: today ? ground : ink }}
                >
                    {day.date}
                </Text>
            </View>
        </Animated.View>
    );
}
