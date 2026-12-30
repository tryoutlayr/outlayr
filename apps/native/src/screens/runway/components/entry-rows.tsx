import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";

import { FlowAmount } from "@/components/amount-text";
import { MonoLabel } from "@/components/mono-label";
import { RowPressable } from "@/components/row-pressable";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import type { RunwayRow, RunwaySource } from "@/data/runway";
import { currencySymbol, symbolPrefix } from "@/domain/money";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const DAY_COLUMN = 24;
const RAIL_COLUMN = 14;

interface EntryRowProps {
    currency: string;
    dayNumber: number | null;
    onPress?: () => void;
    row: RunwayRow;
    showBalance: boolean;
    testID?: string;
}

function detailOf(row: RunwayRow, t: ReturnType<typeof useTranslation>) {
    const { source } = row;
    switch (source.kind) {
        case "transaction": {
            if (row.amount > 0) {
                return { text: t("common.income") };
            }
            return source.category === null ? null : { text: source.category };
        }
        case "cuota": {
            const args = { count: source.count, index: source.index };
            return source.overdue
                ? { danger: true, text: t("runway.detail.installmentOverdue", args) }
                : { text: t("runway.detail.installment", args) };
        }
        case "card": {
            return source.overdue
                ? { danger: true, text: t("runway.detail.cardOverdue") }
                : { text: t("runway.detail.card") };
        }
        case "debt": {
            return { text: t("runway.detail.debt") };
        }
        case "loan": {
            return { text: t("runway.detail.loan", { count: source.count, number: source.number }) };
        }
        case "transfer": {
            return { text: [t("runway.detail.transfer"), source.note].filter(Boolean).join(" · ") };
        }
        case "reserve": {
            return { text: t("runway.detail.goals") };
        }
        default: {
            const unhandled: never = source;
            return unhandled;
        }
    }
}

function textTone(android: boolean) {
    return android ? "text-m3-on-surface" : "text-foreground";
}

function EntryRow({ currency, dayNumber, onPress, row, showBalance }: EntryRowProps) {
    const t = useTranslation();
    const colors = useColors();
    const m3 = useMaterialColors();
    const { showCents } = useDisplaySettings().state;
    const android = Platform.OS === "android";
    const { fontScale } = useWindowDimensions();
    const largeText = useAccessibilityTextSize();
    const detail = detailOf(row, t);
    const name = row.source.kind === "reserve" ? t("runway.reserveName") : row.name;
    let dot = colors.muted;
    if (row.source.kind === "reserve") {
        dot = colors.transfer;
    } else if (row.amount > 0) {
        dot = colors.income;
    } else if (row.amount < 0) {
        dot = android ? m3.primary : colors.overBudget;
    }
    const hairline = android ? m3.outlineVariant : colors.separator;
    const sign = row.amount > 0 ? "+" : "-";
    const changeTone = row.amount > 0 ? "text-income" : textTone(android);
    let detailTone = android ? "text-m3-on-surface-variant" : "text-muted";
    if (detail?.danger) {
        detailTone = "text-danger";
    }
    const body = (
        <>
            <View className="py-2" style={{ width: DAY_COLUMN * fontScale }}>
                {dayNumber === null ? null : (
                    <Text
                        className={cn(
                            "text-footnote tabular-nums",
                            android ? "text-m3-on-surface-variant" : "text-muted"
                        )}
                    >
                        {dayNumber}
                    </Text>
                )}
            </View>
            <View style={{ alignItems: "center", alignSelf: "stretch", width: RAIL_COLUMN }}>
                <View
                    style={{
                        backgroundColor: hairline,
                        bottom: 0,
                        position: "absolute",
                        top: 0,
                        width: StyleSheet.hairlineWidth,
                    }}
                />
                <View
                    style={{
                        backgroundColor: dot,
                        borderRadius: 4,
                        height: 7,
                        marginTop: 8 + 7 * fontScale,
                        width: 7,
                    }}
                />
            </View>
            <View className={cn("flex-1 py-2", largeText ? "gap-1" : "flex-row items-start gap-2")}>
                <View className={cn("gap-0.5", largeText ? undefined : "flex-1")}>
                    <Text
                        className={cn(
                            "font-sans-medium text-callout",
                            android ? "text-m3-on-surface" : "text-foreground"
                        )}
                        numberOfLines={2}
                    >
                        {name}
                    </Text>
                    {detail === null ? null : (
                        <Text className={cn("text-subtitle", detailTone)} numberOfLines={2}>
                            {detail.text}
                        </Text>
                    )}
                </View>
                <View className={cn("gap-0.5", largeText ? "items-start" : "items-end")}>
                    <FlowAmount
                        amount={Math.abs(row.amount)}
                        className={cn("font-sans-medium text-callout tabular-nums", changeTone)}
                        code={currency}
                        prefix={`${sign}${symbolPrefix(currencySymbol(currency))}`}
                        showCents={showCents}
                    />
                    {showBalance ? (
                        <FlowAmount
                            amount={Math.abs(row.balance)}
                            className={cn(
                                "text-footnote tabular-nums",
                                android ? "text-m3-on-surface-variant" : "text-muted"
                            )}
                            code={currency}
                            prefix={`${row.balance < 0 ? "-" : ""}${symbolPrefix(currencySymbol(currency))}`}
                            showCents={showCents}
                        />
                    ) : null}
                </View>
            </View>
        </>
    );
    if (onPress === undefined) {
        return <View className="flex-row items-start gap-2">{body}</View>;
    }
    return (
        <RowPressable accessibilityRole="button" className="flex-row items-start gap-2" onPress={onPress}>
            {body}
        </RowPressable>
    );
}

export interface EntryRowsProps {
    currency: string;
    onPressRow: (source: RunwaySource) => void;
    rows: readonly RunwayRow[];
    showBalance: boolean;
    zone: LedgerZone;
}

export function EntryRows({ currency, onPressRow, rows, showBalance, zone }: EntryRowsProps) {
    const calendar = zonedCalendar(zone);
    return (
        <View>
            {rows.map((row, index) => {
                const key = calendar.dayKey(row.date.getTime());
                const previous = index === 0 ? null : calendar.dayKey(rows[index - 1]?.date.getTime() ?? 0);
                const first = previous !== key;
                const day = calendar.parts(row.date.getTime()).date;
                const onPress = row.source.kind === "reserve" ? undefined : () => onPressRow(row.source);
                return (
                    <EntryRow
                        currency={currency}
                        dayNumber={first ? day : null}
                        key={`${row.id}:${index}`}
                        onPress={onPress}
                        row={row}
                        showBalance={showBalance}
                    />
                );
            })}
        </View>
    );
}

export function EntryHeader({ left, right }: { left: string; right: string }) {
    return (
        <View className="flex-row items-center py-1">
            <MonoLabel>{left}</MonoLabel>
            <View className="flex-1" />
            <MonoLabel>{right}</MonoLabel>
        </View>
    );
}
