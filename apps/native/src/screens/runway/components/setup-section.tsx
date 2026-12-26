import BankIcon from "@hugeicons-pro/core-stroke-rounded/BankIcon";
import CalendarSyncIcon from "@hugeicons-pro/core-stroke-rounded/CalendarSyncIcon";
import FileInputIcon from "@hugeicons-pro/core-stroke-rounded/FileInputIcon";
import MoneyReceive01Icon from "@hugeicons-pro/core-stroke-rounded/MoneyReceive01Icon";
import Wallet01Icon from "@hugeicons-pro/core-stroke-rounded/Wallet01Icon";
import { Pressable, StyleSheet, View } from "react-native";

import { ExpenseDrawing } from "@/components/expense-drawing";
import { Text } from "@/components/text";
import type { RunwayAccount } from "@/data/runway";
import type { DetectedPayday } from "@/domain/payday-detect";
import { useTranslation } from "@/i18n/context";

import { ActionRow } from "./action-row";
import { PaydaySuggestion } from "./payday-suggestion";
import { SectionHeading } from "./section-heading";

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
    const showSuggestion = suggestion !== null && !hasPayday;
    const first = accounts.length === 0 && !hasPayday && !showSuggestion;
    return (
        <View className="pt-2">
            {first ? (
                <View className="gap-3 py-4">
                    <View className="flex-row items-center gap-4">
                        <ExpenseDrawing preset="Cash" size={72} />
                        <View className="flex-1 gap-1">
                            <Text accessibilityRole="header" className="text-foreground font-sans-bold text-title">
                                {t("runway.first.title")}
                            </Text>
                            <Text className="text-muted text-subtitle">{t("runway.first.body")}</Text>
                        </View>
                    </View>
                    <Pressable
                        accessibilityRole="button"
                        className="ios:bg-accent android:bg-m3-primary rounded-full px-6 py-3.5 active:opacity-80"
                        testID="runway-setup-starting"
                        onPress={onStarting}
                    >
                        <Text className="ios:text-accent-foreground android:text-m3-on-primary text-body font-sans-semibold text-center">
                            {t("runway.first.add")}
                        </Text>
                    </Pressable>
                </View>
            ) : null}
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
            {first ? null : <SectionHeading textColor={textColor}>{t("runway.setup.title")}</SectionHeading>}
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            {first || accounts.some((account) => account.group === "spending") ? null : (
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
                <SectionHeading textColor={textColor}>{t("runway.setup.bringIn")}</SectionHeading>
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
