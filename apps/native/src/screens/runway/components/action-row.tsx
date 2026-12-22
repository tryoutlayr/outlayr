import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

interface ActionRowProps {
    accentLabel?: string;
    detail: string;
    hairline?: boolean;
    icon: IconSvgElement;
    onPress: () => void;
    testID?: string;
    title: string;
    trailing: "add" | "chevron";
}

export function ActionRow({
    accentLabel,
    detail,
    hairline = true,
    icon,
    onPress,
    testID,
    title,
    trailing,
}: ActionRowProps) {
    const colors = useColors();
    const m3 = useMaterialColors();
    const android = Platform.OS === "android";
    const rule = android ? m3.outlineVariant : colors.separator;
    const accent = android ? m3.primary : colors.tint;
    return (
        <View>
            <Pressable
                accessibilityRole="button"
                className="min-h-14 flex-row items-center gap-3 py-2.5 active:opacity-60"
                onPress={onPress}
                testID={testID}
            >
                <HugeiconsIcon
                    color={android ? m3.onSurfaceVariant : colors.muted}
                    icon={icon}
                    size={20}
                    strokeWidth={1.7}
                />
                <View className="flex-1 gap-0.5">
                    <Text
                        className={cn("font-sans-medium text-body", android ? "text-m3-on-surface" : "text-foreground")}
                    >
                        {title}
                    </Text>
                    <Text className={cn("text-subtitle", android ? "text-m3-on-surface-variant" : "text-muted")}>
                        {detail}
                    </Text>
                </View>
                {trailing === "add" ? (
                    <Text className="font-sans-semibold text-body" style={{ color: accent }}>
                        {accentLabel}
                    </Text>
                ) : (
                    <HugeiconsIcon
                        color={android ? m3.onSurfaceVariant : colors.muted}
                        icon={ArrowRight01Icon}
                        size={18}
                        strokeWidth={2}
                    />
                )}
            </Pressable>
            {hairline ? <View style={{ backgroundColor: rule, height: StyleSheet.hairlineWidth }} /> : null}
        </View>
    );
}
