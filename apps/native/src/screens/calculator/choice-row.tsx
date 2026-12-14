import { Pressable, View } from "react-native";

import { AppSymbol } from "@/components/app-symbol";
import { Text } from "@/components/text";
import { useColors } from "@/theme/use-colors";

export function ChoiceRow({
    checked,
    label,
    onPress,
    suffix,
    top,
}: {
    checked: boolean;
    label: string;
    onPress: () => void;
    suffix?: string;
    top?: boolean;
}) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            className={[
                "flex-row items-center gap-3 px-4 py-3 active:opacity-60",
                top ? "border-border border-t" : "",
            ].join(" ")}
            onPress={onPress}
        >
            <AppSymbol
                name={checked ? "checkmark.circle.fill" : "circle"}
                size={21}
                tintColor={checked ? colors.tint : colors.muted}
            />
            <View className="flex-1">
                <Text className="text-foreground font-sans-medium text-body">{label}</Text>
                {suffix ? <Text className="text-muted text-caption">{suffix}</Text> : null}
            </View>
        </Pressable>
    );
}
