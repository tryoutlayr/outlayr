import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { RunwayMonth, RunwaySource } from "@/data/runway";
import { monthLongTitle } from "@/domain/dates";
import { useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

import { EntryHeader, EntryRows } from "./entry-rows";

interface MonthListProps {
    accent: string;
    currency: string;
    hairline: string;
    language: Language;
    month: RunwayMonth;
    onPressRow: (source: RunwaySource) => void;
    onUpcoming: () => void;
    showBalance: boolean;
    textColor: string;
    zone: LedgerZone;
}

export function MonthList({
    accent,
    currency,
    hairline,
    language,
    month,
    onPressRow,
    onUpcoming,
    showBalance,
    textColor,
    zone,
}: MonthListProps) {
    const t = useTranslation();
    return (
        <View>
            <View className="flex-row items-center justify-between gap-3 pt-5">
                <Text
                    accessibilityRole="header"
                    className={cn("text-title android:font-sans-medium ios:font-sans-bold", textColor)}
                    style={styles.heading}
                >
                    {monthLongTitle(month.start, language, zone)}
                </Text>
                <Pressable
                    accessibilityRole="button"
                    className="flex-row items-center gap-0.5 active:opacity-60"
                    hitSlop={8}
                    onPress={onUpcoming}
                    testID="runway-upcoming"
                >
                    <Text className="font-sans-medium text-body" style={{ color: accent }}>
                        {t("explore.upcoming")}
                    </Text>
                    <HugeiconsIcon color={accent} icon={ArrowRight01Icon} size={16} strokeWidth={2} />
                </Pressable>
            </View>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            <EntryHeader
                left={t("runway.list.day")}
                right={showBalance ? t("runway.list.changeBalance") : t("runway.list.due")}
            />
            <EntryRows
                currency={currency}
                onPressRow={onPressRow}
                rows={month.rows}
                showBalance={showBalance}
                zone={zone}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    heading: { marginBottom: 6 },
});
