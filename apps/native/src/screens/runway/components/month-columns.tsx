import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { StyleSheet, View } from "react-native";

import { FlowAmount } from "@/components/amount-text";
import { MonoLabel } from "@/components/mono-label";
import { cn } from "@/components/tw";
import type { RunwayMonth } from "@/data/runway";
import { formatSentenceDate } from "@/domain/dates";
import { currencySymbol, symbolPrefix } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

interface MonthColumnsProps {
    currency: string;
    hairline: string;
    largeText: boolean;
    month: RunwayMonth;
    monthIndex: number;
    showCents: boolean;
    textColor: string;
    zone: LedgerZone;
}

export function MonthColumns({
    currency,
    hairline,
    largeText,
    month,
    monthIndex,
    showCents,
    textColor,
    zone,
}: MonthColumnsProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const previousEnd = zonedCalendar(zone).addDays(month.start, -1);
    const todayLabel = monthIndex === 0 ? t("common.today") : formatSentenceDate(previousEnd, language, zone);
    const symbol = symbolPrefix(currencySymbol(currency));
    const cells = [
        {
            align: "flex-start",
            label: todayLabel,
            prefix: `${month.opening < 0 ? "-" : ""}${symbol}`,
            tone: textColor,
            value: month.opening,
        },
        {
            align: "center",
            label: t("common.income"),
            prefix: `+${symbol}`,
            tone: "text-income",
            value: month.income,
        },
        {
            align: "flex-end",
            label: t("runway.outflows"),
            prefix: `-${symbol}`,
            tone: textColor,
            value: month.outflows,
        },
    ] as const;
    return (
        <View>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            <View className={largeText ? "py-2" : "flex-row py-3"}>
                {cells.map((cell) => (
                    <View
                        className={
                            largeText
                                ? "flex-row flex-wrap items-baseline justify-between gap-x-3 py-1"
                                : "flex-1 gap-1"
                        }
                        key={cell.label}
                        style={largeText ? undefined : { alignItems: cell.align }}
                    >
                        <MonoLabel>{cell.label}</MonoLabel>
                        <FlowAmount
                            amount={cell.value}
                            className={cn("font-sans-medium text-body tabular-nums", cell.tone)}
                            code={currency}
                            prefix={cell.prefix}
                            showCents={showCents}
                            size={16}
                        />
                    </View>
                ))}
            </View>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
        </View>
    );
}
