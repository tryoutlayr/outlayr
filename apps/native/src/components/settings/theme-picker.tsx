import { Pressable, View } from "react-native";

import { ThemePreview } from "@/components/settings/theme-preview";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { THEME_OPTIONS } from "@/theme/theme-preference";

/** Goes in a `SettingsCard`. The largest text sizes list the themes, each beside its picture. */
export function ThemePicker({ onChange, value }: { onChange: (value: number) => void; value: number }) {
    const t = useTranslation();
    const largeText = useAccessibilityTextSize();
    return (
        <View
            accessibilityLabel={t("settings.section.appearance")}
            accessibilityRole="radiogroup"
            className={cn("pt-2.5 pb-2", largeText ? "gap-3" : "flex-row gap-2")}
        >
            {THEME_OPTIONS.map((option) => {
                const selected = option.value === value;
                return (
                    <Pressable
                        accessibilityLabel={t(option.label)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        className={cn(
                            "active:opacity-60",
                            largeText ? "flex-row items-center gap-3" : "flex-1 gap-1.5"
                        )}
                        key={option.value}
                        onPress={() => onChange(option.value)}
                    >
                        <View className={largeText ? "w-24" : undefined}>
                            <ThemePreview preference={option.preference} />
                            <View
                                className={cn(
                                    "absolute",
                                    selected
                                        ? "border-tint -inset-[2.5px] rounded-[14.5px] border-[2.5px]"
                                        : "border-separator inset-0 rounded-xl border"
                                )}
                                pointerEvents="none"
                            />
                        </View>
                        <Text
                            className={cn(
                                "text-footnote font-sans-semibold text-foreground",
                                largeText ? "flex-1" : "text-center"
                            )}
                        >
                            {t(option.label)}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}
