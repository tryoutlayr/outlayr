import ArrowLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowLeft01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { HeroNumber } from "@/components/amount-text";
import { OutlinedDateField } from "@/components/material/outlined-date-field";
import { OutlinedDropdownField } from "@/components/material/outlined-dropdown-field";
import { OutlinedSelectField, OutlinedTextField } from "@/components/material/outlined-field";
import { SwitchRow } from "@/components/material/switch-row";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { LoanFields } from "./loan-field-types";

const PRESSED_ALPHA = 0.1;
const MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

function FieldValue({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
    const m3 = useMaterialColors();
    return (
        <Text
            className="text-body font-mono"
            numberOfLines={1}
            style={{ color: muted ? m3.onSurfaceVariant : m3.onSurface }}
        >
            {children}
        </Text>
    );
}

function LoanFieldRow({
    accessibilityValue,
    label,
    onPress,
    value,
    muted = false,
}: {
    accessibilityValue: string;
    label: string;
    onPress: () => void;
    value: string;
    muted?: boolean;
}) {
    return (
        <OutlinedSelectField
            accessibilityValue={accessibilityValue}
            dropdown={false}
            label={label}
            onPress={onPress}
            value={<FieldValue muted={muted}>{value}</FieldValue>}
        />
    );
}

export function LoanFieldsGroup({ fields }: { fields: LoanFields }) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const zone = useLedgerZone(useDatabase());

    if (fields.step === 2) {
        return (
            <View className="gap-4">
                <Pressable
                    accessibilityLabel={fields.backLabel}
                    accessibilityRole="button"
                    android_ripple={{ borderless: true, color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
                    className="flex-row items-center gap-1 self-start rounded-full py-1 pr-2 active:opacity-60"
                    onPress={fields.onBack}
                >
                    <HugeiconsIcon color={m3.primary} icon={ArrowLeft01Icon} size={18} />
                    <Text className="text-body text-m3-primary">{fields.backLabel}</Text>
                </Pressable>

                <View className="items-center gap-1 py-2">
                    <Text className="text-muted text-subtitle">{fields.monthlyPaymentLabel}</Text>
                    <HeroNumber amount={fields.paymentAmount} code={fields.currencyCode} showCents sign="" still />
                    <Pressable
                        accessibilityLabel={fields.changeAmountLabel}
                        accessibilityRole="button"
                        className="active:opacity-60"
                        hitSlop={8}
                        onPress={fields.onPaymentPress}
                    >
                        <Text className="font-sans-semibold text-body text-tint">{fields.changeAmountLabel}</Text>
                    </Pressable>
                </View>

                <View className="flex-row items-center justify-between gap-3 pt-1">
                    <Text className="font-sans-semibold text-title text-foreground">{fields.termsTitle}</Text>
                    <Pressable
                        accessibilityLabel={fields.currencyCode}
                        accessibilityRole="button"
                        className="active:opacity-60"
                        hitSlop={8}
                        onPress={fields.onCurrencyPress}
                    >
                        <Text className="text-muted text-subtitle">{fields.currencyCode}</Text>
                    </Pressable>
                </View>

                <LoanFieldRow
                    accessibilityValue={fields.principalDisplay}
                    label={fields.originalAmountLabel}
                    onPress={fields.onPrincipalPress}
                    value={fields.principalDisplay}
                    muted={fields.principalDisplay === t("accounts.field.notSet")}
                />
                <LoanFieldRow
                    accessibilityValue={fields.balanceDisplay}
                    label={fields.balanceLeftLabel}
                    onPress={fields.onBalancePress}
                    value={fields.balanceDisplay}
                />
                <OutlinedTextField
                    error={fields.interestInvalid}
                    keyboardType="decimal-pad"
                    label={fields.annualInterestLabel}
                    onChangeText={fields.onInterestChange}
                    returnKeyType="done"
                    supportingText={fields.interestInvalid ? t("debts.interest.invalid") : undefined}
                    value={fields.interestText}
                />
                <OutlinedTextField
                    error={fields.termInvalid}
                    keyboardType="number-pad"
                    label={fields.termLabel}
                    onChangeText={fields.onTermChange}
                    returnKeyType="done"
                    supportingText={fields.termInvalid ? t("loans.field.termInvalid") : undefined}
                    value={fields.termText}
                />

                <Text className="font-sans-semibold text-title text-foreground pt-1">{fields.scheduleTitle}</Text>
                <View className="border-border border-t">
                    <View className="border-border flex-row items-center justify-between gap-3 border-b py-3.5">
                        <Text className="text-body text-foreground">{fields.firstPaymentLabel}</Text>
                        <Text className="text-body text-foreground tabular-nums">{fields.firstPaymentValue}</Text>
                    </View>
                    <View className="border-border flex-row items-center justify-between gap-3 border-b py-3.5">
                        <View className="min-w-0 flex-1">
                            <Text className="text-body text-foreground">{fields.nextPaymentLabel}</Text>
                            {fields.nextPaymentDetail === null ? null : (
                                <Text className="text-muted text-subtitle">{fields.nextPaymentDetail}</Text>
                            )}
                        </View>
                        <Text className="text-body text-foreground tabular-nums">{fields.nextPaymentValue}</Text>
                    </View>
                    <View className="border-border flex-row items-center justify-between gap-3 border-b py-3.5">
                        <Text className="text-body text-foreground">{fields.lastPaymentLabel}</Text>
                        <Text className="text-body text-foreground tabular-nums">{fields.lastPaymentValue}</Text>
                    </View>
                </View>
            </View>
        );
    }

    return (
        <View className="gap-4">
            <OutlinedTextField
                autoCapitalize="words"
                label={fields.nameLabel}
                onChangeText={fields.onNameChange}
                onSubmitEditing={fields.onSubmitName}
                placeholder={fields.namePlaceholder}
                returnKeyType="done"
                value={fields.name}
            />
            <OutlinedTextField
                autoCapitalize="words"
                label={fields.lenderLabel}
                onChangeText={fields.onLenderChange}
                returnKeyType="done"
                value={fields.lender}
            />
            <OutlinedDropdownField
                label={fields.paymentDayLabel}
                onChange={(next) => fields.onPaymentDayChange(Number(next))}
                options={MONTH_DAYS.map((day) => ({ label: fields.dayLabel(day), value: String(day) }))}
                value={String(fields.paymentDay)}
            />
            <OutlinedSelectField
                accessibilityValue={fields.frequencyValue}
                dropdown={false}
                label={fields.frequencyLabel}
                value={<FieldValue muted>{fields.frequencyValue}</FieldValue>}
            />
            <OutlinedDateField
                label={fields.firstPaymentLabel}
                zone={zone}
                onChange={fields.onFirstDueChange}
                range={{ end: new Date(4_102_444_800_000), start: new Date(0) }}
                value={fields.firstDue}
            />
            <OutlinedSelectField
                accessibilityValue={fields.paidFromValue}
                label={fields.paidFromLabel}
                onPress={fields.onPaidFromPress}
                value={
                    <FieldValue muted={fields.paidFromValue === t("accounts.field.notSet")}>
                        {fields.paidFromValue}
                    </FieldValue>
                }
            />
            <View className="gap-1">
                <SwitchRow label={fields.autopayLabel} value={fields.autopay} onChange={fields.onAutopayChange} />
                <Text className="text-muted text-subtitle px-1 leading-snug">{fields.autopayFootnote}</Text>
            </View>
        </View>
    );
}
