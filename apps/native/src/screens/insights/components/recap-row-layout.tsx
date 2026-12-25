import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";

export function RecapRowLayout({
    amount,
    change,
    chevronColor,
    hint,
    label,
    onPress,
    summary,
    title,
    wide,
}: {
    amount: string;
    change: number | null;
    chevronColor: string;
    hint: string;
    label: string;
    onPress: () => void;
    summary: string;
    title: string;
    wide: boolean;
}) {
    return (
        <Pressable
            accessibilityHint={hint}
            accessibilityLabel={label}
            accessibilityRole="button"
            className={
                wide
                    ? "border-border flex-row items-center gap-3 border-b py-2 active:opacity-60"
                    : "border-border mb-3 flex-row items-center gap-3 border-b pb-3 active:opacity-60"
            }
            onPress={onPress}
        >
            {wide ? (
                <View className="min-h-6 flex-1 flex-row items-center justify-between gap-3">
                    <Text className="font-sans-semibold text-body text-foreground shrink" numberOfLines={1}>
                        {title}
                    </Text>
                    <View className="flex-row items-baseline gap-2">
                        <Text className="font-sans-semibold text-body text-foreground tabular-nums" numberOfLines={1}>
                            {amount}
                        </Text>
                        {change === null ? null : (
                            <Text className="text-footnote text-muted tabular-nums" numberOfLines={1}>
                                {`${change > 0 ? "+" : ""}${Math.round(change * 100)}%`}
                            </Text>
                        )}
                    </View>
                </View>
            ) : (
                <View className="flex-1 gap-0.5">
                    <Text className="font-sans-semibold text-body text-foreground">{title}</Text>
                    <Text className="text-footnote text-muted" numberOfLines={1}>
                        {summary}
                    </Text>
                </View>
            )}
            <HugeiconsIcon color={chevronColor} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}
