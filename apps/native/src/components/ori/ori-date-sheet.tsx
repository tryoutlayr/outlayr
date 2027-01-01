import { Host } from "@expo/ui/swift-ui";
import { datePickerStyle, labelsHidden } from "@expo/ui/swift-ui/modifiers";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { NativeSheetContent } from "@/components/native-sheet-content";
import { Text } from "@/components/text";
import { useSheetInsets } from "@/components/use-sheet-insets";
import { ZonedDatePicker } from "@/components/zoned-date-picker";
import { useTranslation } from "@/i18n/context";
import { useDatePickerLocale } from "@/screens/budgets/components/compact-date-picker";
import { useColors } from "@/theme/use-colors";

export interface OriDateSheetProps {
    onChange: (next: Date) => void;
    onClose: () => void;
    open: boolean;
    range?: { end?: Date; start?: Date };
    value: Date;
    zone: LedgerZone;
}

const WHEEL_HEIGHT = 216;

export function OriDateSheet({ onChange, onClose, open, range, value, zone }: OriDateSheetProps) {
    const t = useTranslation();
    const colors = useColors();
    const sheetInsets = useSheetInsets();
    const locale = useDatePickerLocale();
    return (
        <BottomSheet
            native
            nativeBackground={colors.background}
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            open={open}
        >
            <SafeAreaInsetsContext.Provider value={sheetInsets}>
                <NativeSheetContent>
                    <View className="flex-row items-center justify-between py-1">
                        <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                            {t("transaction.field.date")}
                        </Text>
                        <Button className="rounded-full" onPress={onClose} size="sm" variant="primary">
                            {t("common.done")}
                        </Button>
                    </View>
                    <Host style={{ height: WHEEL_HEIGHT }}>
                        <ZonedDatePicker
                            displayedComponents={["date"]}
                            modifiers={[datePickerStyle("wheel"), labelsHidden(), locale]}
                            onDateChange={onChange}
                            range={range}
                            selection={value}
                            zone={zone}
                        />
                    </Host>
                </NativeSheetContent>
            </SafeAreaInsetsContext.Provider>
        </BottomSheet>
    );
}
