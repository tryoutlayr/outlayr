import ViewIcon from "@hugeicons-pro/core-stroke-rounded/ViewIcon";
import ViewOffSlashIcon from "@hugeicons-pro/core-stroke-rounded/ViewOffSlashIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Input } from "panelui-native/components/input";
import type { InputProps } from "panelui-native/components/input";
import { useState } from "react";
import { Pressable } from "react-native";

import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

export function TextField({ className, ...input }: InputProps) {
    const colors = useColors();
    return (
        <Input
            autoCapitalize="none"
            autoCorrect={false}
            className={`bg-fr-card text-fr-ink rounded-2xl font-sans ${className ?? ""}`}
            containerClassName="gap-2"
            selectionColor={colors.foreground}
            size="xl"
            {...input}
        />
    );
}

export function PasswordField({ label, labelled, ...input }: InputProps & { label: string; labelled?: boolean }) {
    const t = useTranslation();
    const [revealed, setRevealed] = useState(false);
    const colors = useColors();
    return (
        <TextField
            accessibilityLabel={label}
            label={labelled ? label : undefined}
            endContent={
                <Pressable
                    accessibilityLabel={t(revealed ? "auth.email.hidePassword" : "auth.email.showPassword")}
                    accessibilityRole="button"
                    hitSlop={12}
                    onPress={() => setRevealed(!revealed)}
                >
                    <HugeiconsIcon
                        color={colors.muted}
                        icon={revealed ? ViewOffSlashIcon : ViewIcon}
                        size={22}
                        strokeWidth={1.7}
                    />
                </Pressable>
            }
            secureTextEntry={!revealed}
            {...input}
        />
    );
}
