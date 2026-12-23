import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import ArrowRight02Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Platform, StyleSheet, View } from "react-native";

import type { ActionMenuItem } from "@/components/action-menu";
import { TapMenu } from "@/components/tap-menu";
import { Text } from "@/components/text";
import { formatSentenceDate } from "@/domain/dates";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

interface PaydayNextProps {
    choices: readonly Date[];
    hairline: string;
    onPick: (index: number) => void;
    selectedIndex: number;
    upcoming: readonly Date[];
    zone: LedgerZone;
}

export function PaydayNext({ choices, hairline, onPick, selectedIndex, upcoming, zone }: PaydayNextProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const m3 = useMaterialColors();
    const android = Platform.OS === "android";
    const accent = android ? m3.primary : colors.tint;
    const muted = android ? m3.onSurfaceVariant : colors.muted;
    const [next] = upcoming;
    if (next === undefined) {
        return null;
    }
    const nextLabel = formatSentenceDate(next, language, zone);
    const items: ActionMenuItem[] = choices.map((date, index) => ({
        id: `next-${index}`,
        label: formatSentenceDate(date, language, zone),
        onPress: () => onPick(index),
        state: index === selectedIndex ? "on" : "off",
    }));
    return (
        <>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1 py-1">
                <Text className="font-sans-medium text-caption text-muted">{t("payday.next")}</Text>
                <TapMenu
                    accessibilityLabel={t("payday.field.date")}
                    accessibilityValue={{ text: nextLabel }}
                    items={items}
                    testID="payday-next-menu"
                >
                    <View
                        accessibilityLabel={t("payday.field.date")}
                        accessibilityRole="button"
                        accessibilityValue={{ text: nextLabel }}
                        className="min-h-11 flex-row items-center gap-1"
                        testID={Platform.OS === "ios" ? "payday-next-menu" : undefined}
                    >
                        <Text className="font-sans-semibold text-caption" style={{ color: accent }}>
                            {nextLabel}
                        </Text>
                        <HugeiconsIcon color={accent} icon={ArrowDown01Icon} size={14} strokeWidth={2} />
                    </View>
                </TapMenu>
                {upcoming.slice(1).map((date) => (
                    <View className="flex-row items-center gap-3" key={date.getTime()}>
                        <HugeiconsIcon color={muted} icon={ArrowRight02Icon} size={14} strokeWidth={1.7} />
                        <Text className="font-sans-medium text-caption text-foreground">
                            {formatSentenceDate(date, language, zone)}
                        </Text>
                    </View>
                ))}
            </View>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
        </>
    );
}
