import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { wallpaperColors } from "@/lib/wallpaper-colors";
import { useIsDark } from "@/theme/use-is-dark";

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

function WallpaperSwatch({ selected }: { selected: boolean }) {
    const colors = wallpaperColors(useIsDark() ? "dark" : "light");
    return (
        <Ring color={colors[0] ?? "transparent"} selected={selected}>
            <View className="size-7 flex-row flex-wrap overflow-hidden rounded-full">
                {colors.map((color, index) => (
                    <View className="size-3.5" key={index} style={{ backgroundColor: color }} />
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
        <View accessibilityLabel={label} accessibilityRole="radiogroup" className="-mx-2 flex-row">
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <Pressable
                        accessibilityLabel={option.label}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        // Equal shares: a full touch target on a phone, and room for all six in a narrow pane.
                        className="h-[51px] flex-1 items-center justify-center active:opacity-60"
                        key={option.value}
                        onPress={() => onChange(option.value)}
                    >
                        {option.swatch ? (
                            <Ring color={option.swatch} selected={selected}>
                                <View className="size-7 rounded-full" style={{ backgroundColor: option.swatch }} />
                            </Ring>
                        ) : (
                            <WallpaperSwatch selected={selected} />
                        )}
                    </Pressable>
                );
            })}
        </View>
    );
}
