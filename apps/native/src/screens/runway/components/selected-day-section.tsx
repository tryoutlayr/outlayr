import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { RunwaySource } from "@/data/runway";
import { formatSignedAmount } from "@/domain/account-display";
import { formatChargeDate, formatSentenceDate } from "@/domain/dates";
import { maskedAmount } from "@/domain/money";
import type { RunwayDay } from "@/domain/runway-chart";
import { useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

import { rowName } from "../labels";
import { EntryRows } from "./entry-rows";

interface SelectedDaySectionProps {
    accent: string;
    currency: string;
    days: readonly RunwayDay[];
    hairline: string;
    hidden: boolean;
    language: Language;
    nowMs: number;
    onPressRow: (source: RunwaySource) => void;
    onSelectDay: (day: number) => void;
    onShowMonth: () => void;
    selected: RunwayDay;
    showCents: boolean;
    textColor: string;
    mutedColor: string;
    tintColor: string;
    zone: LedgerZone;
}

export function SelectedDaySection({
    accent,
    currency,
    days,
    hairline,
    hidden,
    language,
    nowMs,
    onPressRow,
    onSelectDay,
    onShowMonth,
    selected,
    showCents,
    textColor,
    mutedColor,
    tintColor,
    zone,
}: SelectedDaySectionProps) {
    const t = useTranslation();
    const selectedIndex = days.findIndex((day) => day.dayOfMonth === selected.dayOfMonth);
    const nextDay = days.slice(selectedIndex + 1).find((day) => day.rows.length > 0) ?? null;
    const nextRow = nextDay?.rows[0];
    const signedMoney = (amount: number) =>
        hidden
            ? `${amount < 0 ? "-" : ""}${maskedAmount(currency)}`
            : formatSignedAmount(amount, currency, showCents, language);
    const beforeAmount = signedMoney(selected.opening);
    const [first] = selected.rows;
    let before: string | null = null;
    if (selected.rows.length === 1 && first !== undefined) {
        before = t("runway.day.before", { amount: beforeAmount, name: rowName(first, t) });
    } else if (selected.rows.length > 1) {
        before = t("runway.day.beforeEntries", { amount: beforeAmount, count: selected.rows.length });
    }
    return (
        <View className="pt-5">
            <View className="flex-row items-start justify-between gap-3">
                <View className="flex-1 gap-0.5">
                    <Text
                        accessibilityRole="header"
                        className={cn("text-title android:font-sans-medium ios:font-sans-bold", textColor)}
                        style={styles.heading}
                    >
                        {formatChargeDate(selected.date, new Date(nowMs), language, zone)}
                    </Text>
                    {before === null ? null : <Text className={cn("text-subtitle", mutedColor)}>{before}</Text>}
                </View>
                <Pressable
                    accessibilityRole="button"
                    className="active:opacity-60"
                    hitSlop={8}
                    onPress={onShowMonth}
                    testID="runway-show-month"
                >
                    <Text className="font-sans-medium text-body" style={{ color: accent }}>
                        {t("runway.showMonth")}
                    </Text>
                </Pressable>
            </View>
            <View className="pt-2">
                <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            </View>
            {selected.rows.length > 0 ? (
                <View className="my-2 rounded-2xl px-3 py-2" style={{ backgroundColor: tintColor }}>
                    <EntryRows
                        currency={currency}
                        onPressRow={onPressRow}
                        rows={selected.rows}
                        showBalance
                        zone={zone}
                    />
                </View>
            ) : null}
            {nextDay === null || nextRow === undefined ? null : (
                <Pressable
                    accessibilityRole="button"
                    className="flex-row items-center py-3 active:opacity-60"
                    onPress={() => onSelectDay(nextDay.dayOfMonth)}
                    testID="runway-next-day"
                >
                    <Text className="font-sans-medium text-body" style={{ color: accent }}>
                        {t("runway.next", {
                            date: formatSentenceDate(nextDay.date, language, zone),
                            name: rowName(nextRow, t),
                        })}
                    </Text>
                </Pressable>
            )}
        </View>
    );
}

const styles = {
    heading: { marginBottom: 6 },
} as const;
