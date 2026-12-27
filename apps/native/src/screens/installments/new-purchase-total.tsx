import { Platform, ScrollView } from "react-native";

import { TransactionFormAmountPad } from "@/components/transaction-form/amount-pad";
import { minorUnitsFor } from "@/domain/money";
import { useTranslation } from "@/i18n/context";

interface PurchaseTotalProps {
    currency: string;
    forward: boolean;
    onChange: (text: string) => void;
    onContentHeight: (height: number) => void;
    onNext: () => void;
    ready: boolean;
    value: string;
}

export function PurchaseTotal({
    currency,
    forward,
    onChange,
    onContentHeight,
    onNext,
    ready,
    value,
}: PurchaseTotalProps) {
    const t = useTranslation();
    // The Android card pads the navigation bar itself, so the scroll view must not.
    return (
        <ScrollView
            className="bg-background flex-1"
            contentContainerClassName={Platform.OS === "android" ? "grow px-5" : "px-5 pb-safe-offset-10"}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={(_, height) => onContentHeight(height)}
        >
            <TransactionFormAmountPad
                code={currency}
                fill={Platform.OS === "android"}
                footer={{ label: t("common.next"), onPress: onNext, tone: ready ? "primary" : "muted" }}
                forward={forward}
                label={t("transaction.field.amount")}
                minorUnits={minorUnitsFor(currency)}
                onChange={onChange}
                showDisplay
                stepKey="installments-new-total"
                value={value}
            />
        </ScrollView>
    );
}
