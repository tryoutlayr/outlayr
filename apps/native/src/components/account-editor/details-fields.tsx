import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { Ref } from "react";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { TextInputInstance } from "react-native";

import { DateDialog, OutlinedDateField } from "@/components/material/outlined-date-field";
import { OutlinedDropdownField } from "@/components/material/outlined-dropdown-field";
import { OutlinedSelectField, OutlinedTextField } from "@/components/material/outlined-field";
import { SwitchRow } from "@/components/material/switch-row";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { formatTargetDate } from "@/domain/dates";
import { addLocalMonths, tomorrowLocal } from "@/domain/local-day";
import { useLanguage, useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

import { LoanFieldsGroup } from "./loan-fields";
import type { AccountFields, CardFields, StatementDueFields, YieldFields } from "./use-account-form";

const SIGN_TARGET = 48;
const PRESSED_ALPHA = 0.1;
const MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1);
const UNSET = "unset";

interface AccountDetailsFieldsProps extends AccountFields {
    name: string;
    nameFieldRef?: Ref<TextInputInstance>;
}

export function AccountDetailsFields({
    balanceEditA11y,
    balanceLabel,
    balanceSignA11y,
    balanceValue,
    card,
    currencyCode,
    currencyLabel,
    kindLabel,
    kindSwitch,
    liability,
    loan,
    name,
    nameFieldRef,
    nameLabel,
    namePlaceholder,
    negative,
    onBalancePress,
    onCurrencyPress,
    onNameChange,
    onSubmitName,
    onToggleLiability,
    onToggleSign,
    yieldFields,
}: AccountDetailsFieldsProps) {
    const m3 = useMaterialColors();
    return (
        <View className="gap-4">
            {kindSwitch === null ? null : (
                <SegmentedControl
                    onChange={(value) => {
                        const picked = kindSwitch.options[value];
                        if (picked !== undefined) {
                            kindSwitch.onChange(picked.value);
                        }
                    }}
                    options={kindSwitch.options.map((option, index) => ({ label: option.label, value: index }))}
                    value={Math.max(
                        0,
                        kindSwitch.options.findIndex((option) => option.value === kindSwitch.value)
                    )}
                />
            )}
            {loan === null ? (
                <>
                    <OutlinedTextField
                        autoCapitalize="words"
                        label={nameLabel}
                        onChangeText={onNameChange}
                        onSubmitEditing={onSubmitName}
                        placeholder={namePlaceholder}
                        ref={nameFieldRef}
                        returnKeyType="done"
                        value={name}
                    />

                    <OutlinedSelectField
                        accessibilityValue={currencyCode}
                        label={currencyLabel}
                        onPress={onCurrencyPress}
                        value={
                            <Text className="text-body font-sans" style={{ color: m3.onSurface }}>
                                {currencyCode}
                            </Text>
                        }
                    />

                    {/* The only thing that tells a card from an overdrawn current account. */}
                    {onToggleLiability ? (
                        <SwitchRow label={kindLabel} onChange={onToggleLiability} value={liability} />
                    ) : null}

                    <OutlinedSelectField
                        accessibilityHint={balanceEditA11y}
                        accessibilityValue={`${negative ? "−" : "+"}${balanceValue}`}
                        dropdown={false}
                        label={balanceLabel}
                        leading={
                            <Pressable
                                accessibilityLabel={balanceSignA11y}
                                accessibilityRole="button"
                                android_ripple={{ borderless: true, color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
                                className="items-center justify-center"
                                onPress={onToggleSign}
                                style={{ height: SIGN_TARGET, width: SIGN_TARGET }}
                            >
                                <Text
                                    className="text-body font-mono"
                                    style={{ color: negative ? m3.onSurface : m3.onSurfaceVariant }}
                                >
                                    {negative ? "−" : "+"}
                                </Text>
                            </Pressable>
                        }
                        onPress={onBalancePress}
                        value={
                            <Text className="text-body font-mono" numberOfLines={1} style={{ color: m3.onSurface }}>
                                {balanceValue}
                            </Text>
                        }
                    />

                    {yieldFields ? <YieldFieldsGroup fields={yieldFields} /> : null}

                    {card ? <CardFieldsGroup card={card} /> : null}
                </>
            ) : (
                <LoanFieldsGroup fields={loan} />
            )}
        </View>
    );
}

function CardFieldsGroup({ card }: { card: CardFields }) {
    const m3 = useMaterialColors();
    const dayOptions = [
        { label: card.notSetLabel, value: UNSET },
        ...MONTH_DAYS.map((day) => ({ label: card.dayLabel(day), value: String(day) })),
    ];
    const toDay = (next: string) => (next === UNSET ? null : Number(next));
    return (
        <>
            <OutlinedSelectField
                accessibilityValue={card.limitValue ?? card.notSetLabel}
                dropdown={false}
                label={card.limitLabel}
                onPress={card.onLimitPress}
                value={
                    <Text
                        className="text-body font-mono"
                        numberOfLines={1}
                        style={{ color: card.limitValue ? m3.onSurface : m3.onSurfaceVariant }}
                    >
                        {card.limitValue ?? card.notSetLabel}
                    </Text>
                }
            />
            <OutlinedDropdownField
                label={card.statementDayLabel}
                onChange={(next) => card.onStatementDayChange(toDay(next))}
                options={dayOptions}
                value={card.statementDay === null ? UNSET : String(card.statementDay)}
            />
            <OutlinedDropdownField
                label={card.paymentDayLabel}
                onChange={(next) => card.onPaymentDayChange(toDay(next))}
                options={dayOptions}
                value={card.paymentDay === null ? UNSET : String(card.paymentDay)}
            />
            {card.statementDue ? <StatementDueField due={card.statementDue} /> : null}
        </>
    );
}

function StatementDueField({ due }: { due: StatementDueFields }) {
    const zone = useLedgerZone(useDatabase());
    return (
        <OutlinedDateField
            label={due.label}
            onChange={due.onChange}
            range={due.range}
            trailing={due.moved ? <ClearButton label={due.clearLabel} onPress={due.onClear} /> : null}
            value={due.date}
            zone={zone}
        />
    );
}

function ClearButton({ label, onPress }: { label: string; onPress: () => void }) {
    const m3 = useMaterialColors();
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            android_ripple={{ borderless: true, color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
            className="items-center justify-center"
            hitSlop={8}
            onPress={onPress}
            style={{ height: SIGN_TARGET, width: SIGN_TARGET }}
        >
            <HugeiconsIcon color={m3.onSurfaceVariant} icon={Cancel01Icon} size={20} strokeWidth={2} />
        </Pressable>
    );
}

/** A fixed yield is an asset's: the rows never show for a card or a person. */
function YieldFieldsGroup({ fields }: { fields: YieldFields }) {
    const m3 = useMaterialColors();
    const t = useTranslation();
    const { language } = useLanguage();
    const [open, setOpen] = useState(false);
    const zone = useLedgerZone(useDatabase());
    const [defaultMaturity] = useState(() => addLocalMonths(Date.now(), 12, zone));
    const notSet = fields.maturityDate === null;
    const maturity = fields.maturityDate ?? defaultMaturity;
    const maturityText = notSet ? fields.notSetLabel : formatTargetDate(maturity, language, zone);
    return (
        <>
            <OutlinedSelectField
                accessibilityValue={fields.interestValue ?? fields.notSetLabel}
                dropdown={false}
                label={fields.interestLabel}
                onPress={fields.onInterestPress}
                value={
                    <Text
                        className="text-body font-mono"
                        numberOfLines={1}
                        style={{ color: fields.interestValue ? m3.onSurface : m3.onSurfaceVariant }}
                    >
                        {fields.interestValue ?? fields.notSetLabel}
                    </Text>
                }
            />
            <OutlinedSelectField
                accessibilityValue={maturityText}
                dropdown={false}
                label={fields.maturityLabel}
                onPress={() => setOpen(true)}
                trailing={
                    notSet ? null : (
                        <ClearButton label={t("accounts.yield.clearMaturity")} onPress={fields.onMaturityClear} />
                    )
                }
                value={
                    <Text
                        className="text-body font-mono"
                        numberOfLines={1}
                        style={{ color: notSet ? m3.onSurfaceVariant : m3.onSurface }}
                    >
                        {maturityText}
                    </Text>
                }
            />
            {open ? (
                <DateDialog
                    zone={zone}
                    onChange={(next) => {
                        setOpen(false);
                        fields.onMaturityChange(next);
                    }}
                    onDismiss={() => setOpen(false)}
                    range={{ start: tomorrowLocal(undefined, zone) }}
                    value={maturity}
                />
            ) : null}
        </>
    );
}
