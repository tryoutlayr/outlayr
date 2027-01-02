import { Platform, Pressable, View } from "react-native";

import { IconTile } from "@/components/settings/icon-tile";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import type { IconTint } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";

const ANDROID = Platform.OS === "android";
const LABEL_CLASS = ANDROID ? "text-m3-primary" : "text-tint";
const DANGER_CLASS = ANDROID ? "text-m3-error" : "text-danger";

export interface WebhookActionProps {
    destructive?: boolean;
    disabled?: boolean;
    icon?: { name: SettingsIconName; tint?: IconTint };
    label: string;
    onPress: () => void;
}

/** A row of a `SettingsCard` that does something instead of opening something. */
export function WebhookAction({ destructive = false, disabled = false, icon, label, onPress }: WebhookActionProps) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            className="flex-row items-center gap-2.5 active:opacity-60"
            disabled={disabled}
            onPress={onPress}
        >
            {icon ? <IconTile icon={icon.name} tint={icon.tint} /> : null}
            <View
                className={cn(
                    "min-h-12 flex-1 justify-center border-t py-2",
                    ANDROID ? "border-m3-outline-variant" : "border-separator"
                )}
            >
                <Text className={cn("text-subtitle font-sans-semibold", destructive ? DANGER_CLASS : LABEL_CLASS)}>
                    {label}
                </Text>
            </View>
        </Pressable>
    );
}
