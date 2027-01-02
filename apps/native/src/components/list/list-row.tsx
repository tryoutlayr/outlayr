import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Pressable, Switch, View } from "react-native";

import { useInCard } from "@/components/list/card-rows";
import { RowShell } from "@/components/list/row-shell";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import type { IconTint } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useColors } from "@/theme/use-colors";

export { PickerRow } from "@/components/list/picker-row";

export function SettingsSection({
    title,
    accessory,
    footer,
    footerLink,
    children,
}: {
    title?: string;
    accessory?: ReactNode;
    footer?: string;
    footerLink?: { label: string; onPress: () => void };
    children?: ReactNode;
}) {
    const colors = useColors();
    return (
        <View className="pt-8">
            {title ? (
                <>
                    <View className="flex-row items-end justify-between gap-3">
                        <Text
                            accessibilityRole="header"
                            className="text-title font-sans-bold text-foreground shrink tracking-tight"
                        >
                            {title}
                        </Text>
                        {accessory}
                    </View>
                    <View className="bg-foreground mt-1.5 h-[1.5px]" />
                </>
            ) : null}
            <View className={title ? undefined : "border-border border-t"}>{children}</View>
            {footer ? (
                <View className="pt-2">
                    <Text className="text-muted text-subtitle leading-snug">{footer}</Text>
                    {footerLink ? (
                        <Pressable
                            accessibilityRole="link"
                            className="flex-row items-center gap-1 self-start pt-3 active:opacity-60"
                            onPress={footerLink.onPress}
                        >
                            <Text className="text-tint text-subtitle font-sans-semibold">{footerLink.label}</Text>
                            <HugeiconsIcon color={colors.tint} icon={ArrowUpRight01Icon} size={14} strokeWidth={2.2} />
                        </Pressable>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}

type ValueTone = "danger" | "muted" | "strong";

const VALUE_COLOR = {
    danger: "text-danger",
    muted: "text-muted",
    strong: "text-foreground font-sans-bold tabular-nums",
} as const satisfies Record<ValueTone, string>;

function RowValue({ lines, tone = "muted", value }: { lines?: number; tone?: ValueTone; value: string }) {
    const inCard = useInCard();
    return (
        <Text className={cn(inCard ? "text-caption shrink" : "text-body", VALUE_COLOR[tone])} numberOfLines={lines}>
            {value}
        </Text>
    );
}

function Disclosure({ external, tone, value }: { external?: boolean; tone?: ValueTone; value?: string }) {
    const colors = useColors();
    const inCard = useInCard();
    return (
        <View className={cn("flex-row items-center gap-1.5", inCard && "shrink")}>
            {value ? <RowValue lines={1} tone={tone} value={value} /> : null}
            <HugeiconsIcon
                color={colors.subtle}
                icon={external ? ArrowUpRight01Icon : ArrowRight01Icon}
                size={16}
                strokeWidth={2.2}
            />
        </View>
    );
}

function RowTrailing({
    external,
    interactive,
    tone,
    value,
}: {
    external?: boolean;
    interactive: boolean;
    tone?: ValueTone;
    value?: string;
}) {
    if (interactive) {
        return <Disclosure external={external} tone={tone} value={value} />;
    }
    if (value) {
        return <RowValue tone={tone} value={value} />;
    }
    return null;
}

/** What a row takes only inside a `SettingsCard`. */
interface CardRowProps {
    /** The line above the row. */
    divider?: boolean;
    /** The icon's tile. Defaults to the icon's own colour. */
    tint?: IconTint;
}

/** For a row whose text reads badly aloud, such as a hidden amount. Without a label, the row reads its own text. */
interface RowSpeechProps {
    accessibilityHint?: string;
    accessibilityLabel?: string;
}

interface LinkRowProps extends CardRowProps, RowSpeechProps {
    destructive?: boolean;
    detail?: string;
    external?: boolean;
    icon?: SettingsIconName;
    leading?: ReactNode;
    noChevron?: boolean;
    onPress?: () => void;
    /** The page this row opens is the one showing beside the list. */
    selected?: boolean;
    title: string;
    value?: string;
    /** `strong` is for an amount. */
    valueTone?: ValueTone;
}

export function LinkRow({
    accessibilityHint,
    accessibilityLabel,
    icon,
    leading,
    title,
    value,
    valueTone,
    detail,
    destructive,
    divider,
    external,
    noChevron,
    onPress,
    selected,
    tint,
}: LinkRowProps) {
    const inCard = useInCard();
    const stacked = useAccessibilityTextSize() && Boolean(value);
    const body = (
        <RowShell
            below={stacked && value ? <RowValue tone={valueTone} value={value} /> : undefined}
            destructive={destructive}
            detail={detail}
            divider={divider}
            icon={icon}
            leading={leading}
            tint={tint}
            title={title}
        >
            <RowTrailing
                external={external}
                interactive={onPress != null && !noChevron}
                tone={valueTone}
                value={stacked ? undefined : value}
            />
        </RowShell>
    );

    if (!onPress) {
        return body;
    }

    return (
        <Pressable
            accessibilityHint={accessibilityHint}
            accessibilityLabel={accessibilityLabel}
            accessibilityRole={external ? "link" : "button"}
            accessibilityState={{ selected }}
            // A selected row bleeds back over its inset, 20pt on the screen and 12pt in a card, to fill to the edge.
            className={cn(
                "active:opacity-60",
                selected && "bg-surface-secondary",
                selected && (inCard ? "-mx-3 px-3" : "-mx-5 px-5")
            )}
            onPress={onPress}
        >
            {body}
        </Pressable>
    );
}

export function ToggleRow({
    divider,
    icon,
    leading,
    tint,
    title,
    detail,
    value,
    onValueChange,
    testID,
    titleLines,
}: CardRowProps & {
    icon?: SettingsIconName;
    leading?: ReactNode;
    title: string;
    detail?: string;
    value: boolean;
    onValueChange: (value: boolean) => void;
    testID?: string;
    titleLines?: number;
}) {
    const colors = useColors();
    const inCard = useInCard();
    return (
        <RowShell
            detail={detail}
            divider={divider}
            icon={icon}
            leading={leading}
            tint={tint}
            title={title}
            titleLines={titleLines}
        >
            <Switch
                accessibilityLabel={title}
                onValueChange={onValueChange}
                // React Native's iOS switch pins itself to the top of its row.
                style={inCard && { alignSelf: "center" }}
                testID={testID}
                trackColor={{ false: colors.subtle, true: colors.tint }}
                value={value}
            />
        </RowShell>
    );
}

export function ChoiceRow({
    accessibilityHint,
    accessibilityLabel,
    label,
    detail,
    leading,
    selected,
    value,
    onPress,
}: RowSpeechProps & {
    label: string;
    detail?: string;
    leading?: ReactNode;
    selected: boolean;
    value?: string;
    onPress: () => void;
}) {
    const colors = useColors();
    const inCard = useInCard();
    if (inCard) {
        return (
            <Pressable
                accessibilityHint={accessibilityHint}
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className="active:opacity-60"
                onPress={onPress}
            >
                <RowShell detail={detail} leading={leading} title={label}>
                    {value ? <RowValue value={value} /> : null}
                    {/* Kept in the row when it is not the choice, so picking another moves no value sideways. */}
                    <View className={selected ? undefined : "opacity-0"}>
                        <HugeiconsIcon color={colors.tint} icon={Tick02Icon} size={20} strokeWidth={2.4} />
                    </View>
                </RowShell>
            </Pressable>
        );
    }
    return (
        <Pressable
            accessibilityHint={accessibilityHint}
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className="border-border flex-row items-center gap-3 border-b py-3.5 active:opacity-60"
            onPress={onPress}
        >
            {leading}
            <View className="flex-1 gap-0.5">
                <Text className="text-body text-foreground">{label}</Text>
                {detail ? <Text className="text-muted text-subtitle leading-snug">{detail}</Text> : null}
            </View>
            {value ? <Text className="text-body text-muted tabular-nums">{value}</Text> : null}
            {selected ? <HugeiconsIcon color={colors.tint} icon={Tick02Icon} size={20} strokeWidth={2.4} /> : null}
        </Pressable>
    );
}
