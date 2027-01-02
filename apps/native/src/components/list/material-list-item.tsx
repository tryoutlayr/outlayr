import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { AccessibilityRole, AccessibilityState } from "react-native";

import { CardRowText } from "@/components/list/card-row-text";
import { useInCard } from "@/components/list/card-rows";
import { IconTile } from "@/components/settings/icon-tile";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { settingsIcon } from "@/components/settings/settings-icons";
import type { IconTint } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

/**
 * Android only, but a plain filename: a `.android.tsx` file type-checks its imports against the plain sibling,
 * so pieces several Android siblings share need a module with no platform twin.
 */

const ICON_SIZE = 24;
const NO_LINES: readonly string[] = [];

interface ListItemFrameProps {
    accessibilityHint?: string;
    accessibilityLabel?: string;
    accessibilityRole?: AccessibilityRole;
    accessibilityState?: AccessibilityState;
    children: ReactNode;
    onPress?: () => void;
    testID?: string;
    twoLine?: boolean;
}

/** Bleeds over the screen's 16dp gutter, or a card's 12dp, so the ripple runs edge to edge. Inert without `onPress`. */
export function ListItemFrame({
    accessibilityHint,
    accessibilityLabel,
    accessibilityRole,
    accessibilityState,
    children,
    onPress,
    testID,
    twoLine = false,
}: ListItemFrameProps) {
    const m3 = useMaterialColors();
    const inCard = useInCard();
    const bleed = inCard ? "-mx-3 px-3" : "-mx-4 px-4";
    const content = inCard ? (
        // The line above a card's row starts at its text, so `ListItemBody` draws it.
        <View className="min-h-12 flex-row items-center gap-3">{children}</View>
    ) : (
        <View
            className={cn(
                "border-m3-outline-variant flex-row items-center gap-4 border-b py-2",
                twoLine ? "min-h-18" : "min-h-14"
            )}
        >
            {children}
        </View>
    );

    if (!onPress) {
        return (
            <View className={bleed} testID={testID}>
                {content}
            </View>
        );
    }
    return (
        <Pressable
            accessibilityHint={accessibilityHint}
            accessibilityLabel={accessibilityLabel}
            accessibilityRole={accessibilityRole}
            accessibilityState={accessibilityState}
            // The pressed state layer: M3's 10% of `onSurface`.
            android_ripple={{ color: withAlpha(m3.onSurface, 0.1) }}
            className={bleed}
            onPress={onPress}
            testID={testID}
        >
            {content}
        </Pressable>
    );
}

interface ListItemIconProps {
    destructive?: boolean;
    icon: SettingsIconName;
    /** The icon's tile, in a card. Defaults to the icon's own colour. */
    tint?: IconTint;
}

export function ListItemIcon({ icon, destructive = false, tint }: ListItemIconProps) {
    const m3 = useMaterialColors();
    const inCard = useInCard();
    if (inCard) {
        return <IconTile icon={icon} tint={tint} />;
    }
    return (
        <HugeiconsIcon
            color={destructive ? m3.error : m3.onSurfaceVariant}
            icon={settingsIcon(icon)}
            size={ICON_SIZE}
            strokeWidth={1.6}
        />
    );
}

interface ListItemTextProps {
    attention?: boolean;
    destructive?: boolean;
    /** Empty entries are dropped. */
    supporting?: readonly (string | null | undefined)[];
    title: string;
}

export function ListItemText({
    attention = false,
    destructive = false,
    supporting = NO_LINES,
    title,
}: ListItemTextProps) {
    const lines = supporting.filter((line): line is string => Boolean(line));
    const inCard = useInCard();
    const titleColor = destructive ? "text-m3-error" : "text-m3-on-surface";
    return (
        <View>
            {inCard ? (
                <CardRowText className={cn("text-subtitle font-sans-semibold", titleColor)} lineHeight={21} size={15}>
                    {title}
                </CardRowText>
            ) : (
                <Text className={cn("text-body leading-6", titleColor)}>{title}</Text>
            )}
            {lines.map((line, index) => {
                const color = attention && index === 0 ? "text-m3-error" : "text-m3-on-surface-variant";
                return inCard ? (
                    <CardRowText className={cn("text-footnote", color)} key={index} lineHeight={18} size={13}>
                        {line}
                    </CardRowText>
                ) : (
                    <Text className={cn("text-caption leading-5", color)} key={index}>
                        {line}
                    </Text>
                );
            })}
        </View>
    );
}

interface ListItemBodyProps {
    children: ReactNode;
    divider?: boolean;
    leading?: ReactNode;
    trailing?: ReactNode;
}

/** A row's lead, text and end. In a card the line above runs from the text, and the largest sizes stack the three. */
export function ListItemBody({ children, divider = true, leading, trailing }: ListItemBodyProps) {
    const inCard = useInCard();
    const largeText = useAccessibilityTextSize();
    if (!inCard) {
        return (
            <>
                {leading}
                <View className="flex-1">{children}</View>
                {trailing}
            </>
        );
    }
    const line = divider && "border-m3-outline-variant border-t";
    if (largeText && leading) {
        return (
            <View className={cn("flex-1 gap-2 py-3", line)}>
                <View className="flex-row items-center justify-between gap-3">
                    <View className="flex-row items-center gap-3">{leading}</View>
                    {trailing}
                </View>
                {children}
            </View>
        );
    }
    return (
        <>
            {leading}
            <View className={cn("min-h-12 flex-1 flex-row items-center gap-3 py-2", line)}>
                <View className="min-w-[40%] flex-1">{children}</View>
                {trailing}
            </View>
        </>
    );
}

interface MaterialListItemProps extends Omit<ListItemFrameProps, "children" | "twoLine"> {
    destructive?: boolean;
    /** In a card, the line above the row. */
    divider?: boolean;
    icon?: SettingsIconName;
    leading?: ReactNode;
    supporting?: readonly (string | null | undefined)[];
    tint?: IconTint;
    title: string;
    trailing?: ReactNode;
}

export function MaterialListItem({
    destructive,
    divider,
    icon,
    leading,
    supporting = NO_LINES,
    tint,
    title,
    trailing,
    ...frame
}: MaterialListItemProps) {
    const iconLead = icon ? <ListItemIcon destructive={destructive} icon={icon} tint={tint} /> : null;
    const lead =
        leading || iconLead ? (
            <>
                {leading}
                {iconLead}
            </>
        ) : undefined;
    return (
        <ListItemFrame {...frame} twoLine={supporting.some(Boolean)}>
            <ListItemBody divider={divider} leading={lead} trailing={trailing}>
                <ListItemText destructive={destructive} supporting={supporting} title={title} />
            </ListItemBody>
        </ListItemFrame>
    );
}
