import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { monthDayRows, ordinalDay } from "@/data/settings-core";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage } from "@/i18n/context";

import type { MonthDayGridProps } from "./month-day-grid";

export type { MonthDayGridProps } from "./month-day-grid";

export function MonthDayGrid({ onChange, value }: MonthDayGridProps) {
    const { language } = useLanguage();
    const largeText = useAccessibilityTextSize();
    return (
        <View className="w-full">
            {monthDayRows(largeText ? 4 : 7).map((days) => (
                <View className={cn("flex-row", !largeText && "h-11")} key={days[0]}>
                    {days.map((day) => {
                        const selected = day === value;
                        return (
                            <Pressable
                                accessibilityLabel={ordinalDay(day, language)}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: selected }}
                                className={cn(
                                    "flex-1 items-center justify-center active:opacity-60",
                                    largeText && "aspect-square p-1"
                                )}
                                key={day}
                                onPress={() => onChange(day)}
                            >
                                <View
                                    className={cn(
                                        "items-center justify-center",
                                        largeText ? "flex-1 self-stretch" : "size-[38px]"
                                    )}
                                >
                                    {/* Its own view: Android draws a colour added after mount without the rounding. */}
                                    {selected ? <View className="bg-m3-primary absolute inset-0 rounded-full" /> : null}
                                    <Text
                                        className={cn(
                                            "text-body tabular-nums",
                                            selected ? "text-m3-on-primary font-sans-bold" : "text-m3-on-surface"
                                        )}
                                    >
                                        {day}
                                    </Text>
                                </View>
                            </Pressable>
                        );
                    })}
                </View>
            ))}
        </View>
    );
}
