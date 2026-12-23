import { Platform, Pressable, View } from "react-native";

import { AmountNumpad } from "@/components/amount-numpad";
import { InlineFailure } from "@/components/form/inline-failure";
import { Text } from "@/components/text";
import { SheetCommitButton } from "@/screens/budgets/components/sheet-commit-button";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

interface PaydayFooterProps {
    amountText: string;
    currency: string;
    failure: string | null;
    keepLabel: string;
    minorUnits: number;
    onChangeAmount: (next: string) => void;
    onKeep: () => void;
    onSave: () => void;
    saveLabel: string;
    saving: boolean;
    showKeep: boolean;
}

export function PaydayFooter({
    amountText,
    currency,
    failure,
    keepLabel,
    minorUnits,
    onChangeAmount,
    onKeep,
    onSave,
    saveLabel,
    saving,
    showKeep,
}: PaydayFooterProps) {
    const colors = useColors();
    const m3 = useMaterialColors();
    const accent = Platform.OS === "android" ? m3.primary : colors.tint;
    return (
        <>
            <View testID="payday-numpad">
                <AmountNumpad
                    code={currency}
                    minorUnits={minorUnits}
                    onChange={onChangeAmount}
                    showDisplay={false}
                    value={amountText}
                />
            </View>
            <InlineFailure message={failure} />
            <View className="pt-4">
                <SheetCommitButton disabled={saving} label={saveLabel} onPress={onSave} testID="payday-save" />
            </View>
            {showKeep ? (
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: saving }}
                    className="min-h-11 items-center justify-center pt-2 active:opacity-60"
                    disabled={saving}
                    onPress={onKeep}
                    style={saving ? { opacity: 0.4 } : undefined}
                    testID="payday-keep"
                >
                    <Text className="font-sans-medium text-body" style={{ color: accent }}>
                        {keepLabel}
                    </Text>
                </Pressable>
            ) : null}
        </>
    );
}
