import type { ReactNode } from "react";
import { View } from "react-native";

import { PressScale } from "@/components/press-scale";
import type { PressScaleProps } from "@/components/press-scale";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useAreaColors } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

import { IconTile } from "./icon-tile";
import type { SettingsIconName } from "./settings-icons";

const RADIUS = 14;

export interface AreaRowProps extends Omit<PressScaleProps, "children" | "className"> {
    /** Spoken and drawn, already formatted. */
    amount?: string;
    area: SettingsArea;
    /** Decoration at the end of the row, never spoken. Left out at the largest text sizes. */
    art?: ReactNode;
    detail?: string;
    icon: SettingsIconName;
    selected: boolean;
    title: string;
}

/** An area in the list of a wide screen, with its page beside it. The selected one takes that page's colours. */
export function AreaRow({ amount, area, art, detail, icon, selected, title, ...pressable }: AreaRowProps) {
    const { ground, ink } = useAreaColors(area);
    const { foreground, muted } = useColors();
    const largeText = useAccessibilityTextSize();
    const strong = { color: selected ? ink : foreground };
    return (
        <PressScale
            accessibilityLabel={[title, detail, amount].filter(Boolean).join(", ")}
            accessibilityRole="button"
            {...pressable}
            accessibilityState={{ selected }}
        >
            <View
                className={cn("min-h-[46px] gap-2.5 px-2.5 py-1", largeText ? "items-start" : "flex-row items-center")}
                // Without the key the row keeps its stacked widths when the text gets smaller, as `AreaTilePair` does.
                key={largeText ? "stacked" : "row"}
                // All at once: Android draws square corners on a colour that arrives after its radius.
                style={
                    selected ? { backgroundColor: ground, borderCurve: "continuous", borderRadius: RADIUS } : undefined
                }
            >
                <IconTile icon={icon} />
                <View className={largeText ? undefined : "flex-1"}>
                    <Text className="text-subtitle font-sans-bold" style={strong}>
                        {title}
                    </Text>
                    {detail ? (
                        <Text className="text-footnote" style={{ color: selected ? ink : muted }}>
                            {detail}
                        </Text>
                    ) : null}
                </View>
                {amount ? (
                    <Text className="text-subtitle font-sans-bold tabular-nums" style={strong}>
                        {amount}
                    </Text>
                ) : null}
                {art && !largeText ? (
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        {art}
                    </View>
                ) : null}
                {selected && !largeText ? (
                    <View className="size-[7px] rounded-full" style={{ backgroundColor: ink }} />
                ) : null}
            </View>
        </PressScale>
    );
}
