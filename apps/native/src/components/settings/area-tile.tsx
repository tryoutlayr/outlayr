import type { ReactNode } from "react";
import { View } from "react-native";

import { PressScale } from "@/components/press-scale";
import type { PressScaleProps } from "@/components/press-scale";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { withAlpha } from "@/theme/shade";
import { useAreaColors } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

import { AreaContext, useArea } from "./area-context";
import { IconTile } from "./icon-tile";
import type { SettingsIconName } from "./settings-icons";

const ICON = 26;

export interface AreaTileProps extends Omit<PressScaleProps, "children" | "className"> {
    /** Spoken and drawn, already formatted. */
    amount?: string;
    area: SettingsArea;
    /** Top right, at most 58 by 46: a `LogoStack` or a picture. Decoration, never spoken. */
    art?: ReactNode;
    detail?: string;
    icon: SettingsIconName;
    /** An `AreaTileBadge` in the place of `art`, spoken with the title. */
    status?: { label: string; on: boolean };
    title: string;
    /** One full-width line instead of half a row. */
    wide?: boolean;
}

/** An area on the Settings home. Every other prop reaches the Pressable, so it can be the child of a `Link asChild`. */
export function AreaTile({
    amount,
    area,
    art,
    detail,
    icon,
    status,
    title,
    wide = false,
    ...pressable
}: AreaTileProps) {
    const { ground, ink } = useAreaColors(area);
    const largeText = useAccessibilityTextSize();
    const words = (
        <View className={cn("shrink", wide && !largeText && "flex-1")}>
            <Text
                className="text-subtitle font-sans-bold"
                numberOfLines={largeText ? undefined : 2}
                style={{ color: ink }}
            >
                {title}
            </Text>
            {detail ? (
                <Text className="text-footnote" style={{ color: ink }}>
                    {detail}
                </Text>
            ) : null}
        </View>
    );
    const figure = amount ? (
        <Text
            adjustsFontSizeToFit={largeText}
            className="text-callout font-sans-bold tabular-nums"
            numberOfLines={1}
            style={{ color: ink }}
        >
            {amount}
        </Text>
    ) : null;
    const picture =
        art || status ? (
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {status ? <AreaTileBadge label={status.label} on={status.on} /> : art}
            </View>
        ) : null;
    return (
        <PressScale
            accessibilityLabel={[title, status?.label, detail, amount].filter(Boolean).join(", ")}
            accessibilityRole="button"
            {...pressable}
            className="flex-1"
        >
            <View
                className={cn(
                    "flex-1 overflow-hidden rounded-[20px] px-3 py-2.5",
                    wide && !largeText ? "min-h-[70px] flex-row items-center gap-2.5" : "min-h-[84px] justify-between"
                )}
                style={{ backgroundColor: ground, borderCurve: "continuous" }}
            >
                <AreaContext value={area}>
                    {wide && !largeText ? (
                        <>
                            <IconTile icon={icon} size={ICON} />
                            {words}
                            <View className="items-end gap-1">
                                {figure}
                                {picture}
                            </View>
                        </>
                    ) : (
                        <>
                            <View className="flex-row items-start justify-between gap-2 pb-1">
                                <IconTile icon={icon} size={ICON} />
                                {picture}
                            </View>
                            {words}
                            {figure}
                        </>
                    )}
                </AreaContext>
            </View>
        </PressScale>
    );
}

/** Two tiles side by side, as tall as the taller one. The largest text sizes give each its own line. */
export function AreaTilePair({ children }: { children: readonly [ReactNode, ReactNode] }) {
    const [first, second] = children;
    const largeText = useAccessibilityTextSize();
    return (
        <View className={cn("gap-2.5", !largeText && "flex-row")}>
            <View className={largeText ? undefined : "flex-1"}>{first}</View>
            <View className={largeText ? undefined : "flex-1"}>{second}</View>
        </View>
    );
}

/** The state of an area, on its tile. The dot shows only while it is on. */
export function AreaTileBadge({ label, on }: { label: string; on: boolean }) {
    const { ink } = useArea();
    const colors = useColors();
    return (
        <View
            className="flex-row items-center gap-1.5 rounded-full px-2 py-1"
            style={{ backgroundColor: withAlpha(ink, 0.16) }}
        >
            {on ? <View className="size-[7px] rounded-full" style={{ backgroundColor: colors.income }} /> : null}
            <Text className="text-label font-sans-bold" style={{ color: ink }}>
                {label}
            </Text>
        </View>
    );
}
