import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { Pressable, View } from "react-native";

import { useColors } from "@/theme/use-colors";

import { COMPACT_ROW_TYPE } from "./compact-rows";
import { MonoLabel } from "./mono-label";
import { ROW_TYPE } from "./row-type";
import { Text } from "./text";
import { cn } from "./tw";

interface ActionRow {
    icon: IconSvgElement;
    label: string;
    onPress: () => void;
    testID?: string;
}

interface ActionRowsProps {
    plain?: boolean;
    rows: readonly (ActionRow | null)[];
    title: string;
}

export function ActionRows({ plain, rows, title }: ActionRowsProps) {
    const colors = useColors();
    const visible = rows.filter((row) => row !== null);
    if (visible.length === 0) {
        return null;
    }
    return (
        <View className="gap-1.5">
            {plain ? (
                <Text accessibilityRole="header" className="text-muted text-footnote font-sans">
                    {title}
                </Text>
            ) : (
                <MonoLabel accessibilityRole="header">{title}</MonoLabel>
            )}
            <View className="border-border border-t">
                {visible.map(({ icon, label, onPress, testID }) => (
                    <Pressable
                        key={testID ?? label}
                        accessibilityRole="button"
                        accessibilityLabel={label}
                        testID={testID}
                        onPress={onPress}
                        className="flex-row items-center gap-3 active:opacity-60"
                    >
                        <View className="w-8 items-center">
                            <HugeiconsIcon icon={icon} size={20} color={colors.foreground} strokeWidth={1.75} />
                        </View>
                        <View className="border-border min-h-11 flex-1 flex-row items-center gap-2 border-b py-2">
                            <Text
                                maxFontSizeMultiplier={2}
                                className={cn(
                                    "text-foreground flex-1",
                                    plain ? COMPACT_ROW_TYPE.title : ROW_TYPE.title
                                )}
                            >
                                {label}
                            </Text>
                            <HugeiconsIcon icon={ArrowRight01Icon} size={16} color={colors.muted} strokeWidth={2} />
                        </View>
                    </Pressable>
                ))}
            </View>
        </View>
    );
}
