import { Pressable, View } from "react-native";

import { useInCard } from "@/components/list/card-rows";
import { ListItemBody, ListItemFrame, ListItemIcon, ListItemText } from "@/components/list/material-list-item";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { monthDayRows, ordinalDay } from "@/data/settings-core";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage } from "@/i18n/context";

import type { MonthDayGridProps, MonthRowProps } from "./month-day-grid";

export type { MonthDayGridProps, MonthRowProps } from "./month-day-grid";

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
                                        "items-center justify-center rounded-full",
                                        largeText ? "flex-1 self-stretch" : "size-[38px]",
                                        selected && "bg-m3-primary"
                                    )}
                                >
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

export function MonthRow({ icon, note, onChange, title, value }: MonthRowProps) {
    const inCard = useInCard();
    const { language } = useLanguage();
    return (
        <ListItemFrame>
            <View className={cn("flex-1", inCard ? "gap-1 pb-3" : "gap-2 py-2")}>
                <View className={cn("flex-row items-center", inCard ? "gap-3" : "gap-4")}>
                    <ListItemBody
                        leading={<ListItemIcon icon={icon} />}
                        trailing={
                            <Text className="text-body text-m3-on-surface-variant tabular-nums">
                                {ordinalDay(value, language)}
                            </Text>
                        }
                    >
                        <ListItemText title={title} />
                    </ListItemBody>
                </View>
                <MonthDayGrid onChange={onChange} value={value} />
                <Text className="text-caption text-m3-on-surface-variant leading-5">{note}</Text>
            </View>
        </ListItemFrame>
    );
}
