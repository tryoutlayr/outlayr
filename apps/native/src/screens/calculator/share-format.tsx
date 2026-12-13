import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import type { CalculatorShareFormat } from "@/domain/calculator-share";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

interface ShareFormatProps {
    allowDetails: boolean;
    mode: CalculatorShareFormat;
    onMode: (mode: CalculatorShareFormat) => void;
}

export function ShareFormat({ allowDetails, mode, onMode }: ShareFormatProps) {
    const t = useTranslation();
    const colors = useColors();
    const choices: readonly { key: CalculatorShareFormat; label: string }[] = allowDetails
        ? [
              { key: "details", label: t("calculator.share.mode.details") },
              { key: "text", label: t("calculator.share.mode.request") },
              { key: "image", label: t("calculator.share.mode.image") },
          ]
        : [
              { key: "text", label: t("calculator.share.mode.text") },
              { key: "image", label: t("calculator.share.mode.image") },
          ];
    return (
        <View className="bg-surface flex-row rounded-full p-1">
            {choices.map((choice) => {
                const active = mode === choice.key;
                return (
                    <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        className="flex-1 items-center justify-center rounded-full px-1 py-2 active:opacity-65"
                        key={choice.key}
                        onPress={() => onMode(choice.key)}
                        style={active ? { backgroundColor: colors.accent } : undefined}
                    >
                        <Text
                            adjustsFontSizeToFit
                            className="font-sans-medium text-callout text-center"
                            minimumFontScale={0.75}
                            numberOfLines={1}
                            style={{ color: active ? colors.accentForeground : colors.muted }}
                        >
                            {choice.label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}
