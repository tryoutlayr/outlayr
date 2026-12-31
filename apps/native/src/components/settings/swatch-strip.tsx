import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useMaterialColors } from "@/theme/use-material-colors";

export interface SwatchOption {
    label: string;
    /** The wallpaper's option has none: it shows the four colours the phone took from it. */
    swatch?: string;
    value: number;
}

function Ring({ children, color, selected }: { children: ReactNode; color: string; selected: boolean }) {
    return (
        <View
            className="size-[37px] items-center justify-center rounded-full border-2"
            style={{ borderColor: selected ? color : "transparent" }}
        >
            {children}
        </View>
    );
}

function DynamicSwatch({ selected }: { selected: boolean }) {
    const m3 = useMaterialColors();
    return (
        <Ring color={m3.primary} selected={selected}>
            <View className="size-7 flex-row flex-wrap overflow-hidden rounded-full">
                {(["primary", "secondary", "tertiary", "primaryContainer"] as const).map((role) => (
                    <View className="size-3.5" key={role} style={{ backgroundColor: m3[role] }} />
                ))}
            </View>
        </Ring>
    );
}

/** One row of colours, for a `SettingsCard`. */
export function SwatchStrip({
    label,
    onChange,
    options,
    value,
}: {
    /** Read aloud only. */
    label: string;
    onChange: (value: number) => void;
    options: readonly SwatchOption[];
    value: number;
}) {
    return (
        <View accessibilityLabel={label} accessibilityRole="radiogroup" className="flex-row justify-between">
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <Pressable
                        accessibilityLabel={option.label}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        className="h-[51px] items-center justify-center active:opacity-60"
                        hitSlop={{ left: 4, right: 4 }}
                        key={option.value}
                        onPress={() => onChange(option.value)}
                    >
                        {option.swatch ? (
                            <Ring color={option.swatch} selected={selected}>
                                <View className="size-7 rounded-full" style={{ backgroundColor: option.swatch }} />
                            </Ring>
                        ) : (
                            <DynamicSwatch selected={selected} />
                        )}
                    </Pressable>
                );
            })}
        </View>
    );
}
