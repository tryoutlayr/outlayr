import BankIcon from "@hugeicons-pro/core-stroke-rounded/BankIcon";
import CalendarSyncIcon from "@hugeicons-pro/core-stroke-rounded/CalendarSyncIcon";
import FileInputIcon from "@hugeicons-pro/core-stroke-rounded/FileInputIcon";
import MoneyReceive01Icon from "@hugeicons-pro/core-stroke-rounded/MoneyReceive01Icon";
import Wallet01Icon from "@hugeicons-pro/core-stroke-rounded/Wallet01Icon";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { RunwayAccount } from "@/data/runway";
import type { DetectedPayday } from "@/domain/payday-detect";
import { useTranslation } from "@/i18n/context";

import { ActionRow } from "./action-row";
import { PaydaySuggestion } from "./payday-suggestion";

interface SetupSectionProps {
    accounts: readonly RunwayAccount[];
    accentLabel: string;
    currency: string;
    hairline: string;
    hasPayday: boolean;
    onBankAlerts: () => void;
    onBill: () => void;
    onEditSuggestion: () => void;
    onImport: () => void;
    onPayday: () => void;
    onStarting: () => void;
    suggestion: DetectedPayday | null;
    textColor: string;
}

export function SetupSection({
    accounts,
    accentLabel,
    currency,
    hairline,
    hasPayday,
    onBankAlerts,
    onBill,
    onEditSuggestion,
    onImport,
    onPayday,
    onStarting,
    suggestion,
    textColor,
}: SetupSectionProps) {
    const t = useTranslation();
    const heading = cn("text-title android:font-sans-medium ios:font-sans-bold", textColor);
    const showSuggestion = suggestion !== null && !hasPayday;
    return (
        <View className="pt-2">
            {showSuggestion ? (
                <View className="pb-5">
                    <PaydaySuggestion
                        key={suggestion.key}
                        accounts={accounts}
                        currency={currency}
                        onEdit={onEditSuggestion}
                        suggestion={suggestion}
                    />
                </View>
            ) : null}
            <Text accessibilityRole="header" className={heading} style={styles.heading}>
                {t("runway.setup.title")}
            </Text>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            {accounts.some((account) => account.group === "spending") ? null : (
                <ActionRow
                    accentLabel={accentLabel}
                    detail={t("runway.setup.starting.detail")}
                    icon={Wallet01Icon}
                    onPress={onStarting}
                    testID="runway-setup-starting"
                    title={t("runway.setup.starting.title")}
                    trailing="add"
                />
            )}
            {hasPayday || showSuggestion ? null : (
                <ActionRow
                    accentLabel={accentLabel}
                    detail={t("runway.setup.payday.detail")}
                    icon={MoneyReceive01Icon}
                    onPress={onPayday}
                    testID="runway-setup-payday"
                    title={t("runway.setup.payday.title")}
                    trailing="add"
                />
            )}
            <ActionRow
                accentLabel={accentLabel}
                detail={t("runway.missing.bills.detail")}
                icon={CalendarSyncIcon}
                onPress={onBill}
                testID="runway-setup-bills"
                title={t("runway.missing.bills.title")}
                trailing="add"
            />
            <View className="pt-6">
                <Text accessibilityRole="header" className={heading} style={styles.heading}>
                    {t("runway.setup.bringIn")}
                </Text>
                <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
                <ActionRow
                    detail={t("runway.setup.alerts.detail")}
                    hairline
                    icon={BankIcon}
                    onPress={onBankAlerts}
                    testID="runway-setup-alerts"
                    title={t("runway.setup.alerts.title")}
                    trailing="chevron"
                />
                <ActionRow
                    detail={t("runway.setup.import.detail")}
                    hairline={false}
                    icon={FileInputIcon}
                    onPress={onImport}
                    testID="runway-setup-import"
                    title={t("runway.setup.import.title")}
                    trailing="chevron"
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    heading: { marginBottom: 6 },
});
