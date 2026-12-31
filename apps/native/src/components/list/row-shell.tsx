import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import type { TextProps } from "react-native";

import { CardRowText } from "@/components/list/card-row-text";
import { useInCard } from "@/components/list/card-rows";
import { IconTile } from "@/components/settings/icon-tile";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { settingsIcon } from "@/components/settings/settings-icons";
import type { IconTint } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useColors } from "@/theme/use-colors";

const GLYPH = 20;

const TITLE_INSET = "pl-8";

export interface RowShellProps {
    /** Paints `detail` as a problem to fix. */
    attention?: boolean;
    below?: ReactNode;
    children?: ReactNode;
    destructive?: boolean;
    detail?: string;
    /** In a card, the line above the row. */
    divider?: boolean;
    /** `below` and `detail` start under the icon instead of the title. */
    flush?: boolean;
    icon?: SettingsIconName;
    leading?: ReactNode;
    onTitleLines?: (lines: number) => void;
    /** The icon's tile, in a card. Defaults to the icon's own colour. */
    tint?: IconTint;
    title: string;
    titleEllipsizeMode?: TextProps["ellipsizeMode"];
    titleLines?: number;
}

export function RowShell(props: RowShellProps) {
    return useInCard() ? <CardRowShell {...props} /> : <RuledRowShell {...props} />;
}

function CardRowShell({
    attention = false,
    below,
    children,
    destructive,
    detail,
    divider = true,
    icon,
    leading,
    tint,
    title,
}: RowShellProps) {
    const largeText = useAccessibilityTextSize();
    const lead = leading ?? (icon ? <IconTile icon={icon} tint={tint} /> : null);
    const line = divider && "border-separator border-t";
    const text = (
        <>
            <CardRowText
                className={cn("text-subtitle font-sans-semibold", destructive ? "text-danger" : "text-foreground")}
                lineHeight={21}
                numberOfLines={largeText ? undefined : 2}
                size={15}
            >
                {title}
            </CardRowText>
            {detail ? (
                <CardRowText
                    className={cn("text-footnote", attention ? "text-danger" : "text-muted")}
                    lineHeight={18}
                    size={13}
                >
                    {detail}
                </CardRowText>
            ) : null}
        </>
    );
    if (largeText && lead !== null) {
        // Beside its icon and its control, a title this large would break inside words.
        return (
            <View className={cn("gap-2 py-3", line)}>
                <View className="flex-row items-center justify-between gap-3">
                    {lead}
                    {children}
                </View>
                {text}
                {below}
            </View>
        );
    }
    return (
        <View>
            <View className="flex-row items-center gap-2.5">
                {lead}
                <View className={cn("min-h-12 flex-1 flex-row items-center gap-2.5 py-1.5", line)}>
                    <View className="min-w-[40%] flex-1">{text}</View>
                    {children}
                </View>
            </View>
            {below ? <View className="items-start pb-3">{below}</View> : null}
        </View>
    );
}

function RuledRowShell({
    attention = false,
    icon,
    leading,
    title,
    titleLines = 1,
    titleEllipsizeMode,
    destructive,
    detail,
    children,
    below,
    flush = false,
    onTitleLines,
}: RowShellProps) {
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const hasLeading = icon !== undefined || leading !== undefined;
    return (
        <View className="border-border border-b py-3.5">
            <View className="flex-row items-center gap-3">
                {leading ??
                    (icon ? (
                        <HugeiconsIcon
                            color={destructive ? colors.danger : colors.foreground}
                            icon={settingsIcon(icon)}
                            size={GLYPH}
                            strokeWidth={1.9}
                        />
                    ) : null)}
                <Text
                    className={cn("text-body flex-1", destructive ? "text-danger" : "text-foreground")}
                    ellipsizeMode={titleEllipsizeMode}
                    numberOfLines={titleEllipsizeMode === undefined && largeText ? Math.max(titleLines, 2) : titleLines}
                    onTextLayout={onTitleLines ? (event) => onTitleLines(event.nativeEvent.lines.length) : undefined}
                >
                    {title}
                </Text>
                {children}
            </View>
            {below ? <View className={cn(hasLeading && !flush && TITLE_INSET, "items-start")}>{below}</View> : null}
            {detail ? (
                <Text
                    className={cn(
                        hasLeading && !flush && TITLE_INSET,
                        attention ? "text-danger" : "text-muted",
                        "text-subtitle mt-2 leading-snug"
                    )}
                >
                    {detail}
                </Text>
            ) : null}
        </View>
    );
}
