import { Host } from "@expo/ui/swift-ui";
import {
    accessibilityIdentifier,
    accessibilityLabel as swiftAccessibilityLabel,
    accessibilityValue as swiftAccessibilityValue,
    datePickerStyle,
    labelsHidden,
} from "@expo/ui/swift-ui/modifiers";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { SentenceBlank } from "@/components/sentence/sentence-blank";
import { SentenceValue } from "@/components/sentence/sentence-value";
import { ZonedDatePicker } from "@/components/zoned-date-picker";
import { useDatePickerLocale } from "@/screens/budgets/components/compact-date-picker";

export interface PaydayDateSlotProps {
    accessibilityLabel: string;
    emptyLabel: string;
    flagged: boolean;
    onChange: (next: Date) => void;
    range: { start: Date };
    testID: string;
    value: Date | null;
    valueLabel: string | null;
    zone: LedgerZone;
}

export function PaydayDateSlot({
    accessibilityLabel,
    emptyLabel,
    flagged,
    onChange,
    range,
    testID,
    value,
    valueLabel,
    zone,
}: PaydayDateSlotProps) {
    const locale = useDatePickerLocale();
    const [size, setSize] = useState({ height: 0, width: 0 });
    // The picker reports only a change, and clamps to its range: an empty field rests on the day before the first
    // one, so that first day can still be picked.
    const start = value === null ? zonedCalendar(zone).addDays(range.start, -1) : range.start;
    const selection = value ?? start;
    return (
        <View
            onLayout={({ nativeEvent: { layout } }) => {
                if (layout.height !== size.height || layout.width !== size.width) {
                    setSize({ height: layout.height, width: layout.width });
                }
            }}
            style={styles.wrapper}
        >
            {size.width > 0 && size.height > 0 ? (
                <View style={[styles.picker, { height: size.height, width: size.width }]}>
                    <Host style={{ height: size.height, width: size.width }}>
                        <ZonedDatePicker
                            zone={zone}
                            displayedComponents={["date"]}
                            modifiers={[
                                datePickerStyle("compact"),
                                labelsHidden(),
                                locale,
                                swiftAccessibilityLabel(accessibilityLabel),
                                swiftAccessibilityValue(valueLabel ?? emptyLabel),
                                accessibilityIdentifier(testID),
                            ]}
                            onDateChange={onChange}
                            range={{ start }}
                            selection={selection}
                        />
                    </Host>
                </View>
            ) : null}
            {/* Opaque so the native compact picker underneath stays invisible while it handles the tap. */}
            <View
                accessibilityElementsHidden
                className="bg-background min-h-11 justify-center"
                importantForAccessibility="no-hide-descendants"
                pointerEvents="none"
            >
                {valueLabel === null ? (
                    <SentenceBlank
                        accessibilityLabel={accessibilityLabel}
                        flagged={flagged}
                        label={emptyLabel}
                        onPress={() => undefined}
                        shake={flagged}
                    />
                ) : (
                    <SentenceValue
                        accessibilityLabel={accessibilityLabel}
                        flagged={flagged}
                        onPress={() => undefined}
                        shake={flagged}
                        value={valueLabel}
                    />
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    picker: { left: 0, overflow: "hidden", position: "absolute", top: 0 },
    wrapper: { alignSelf: "flex-start", position: "relative" },
});
