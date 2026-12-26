import { SegmentedButton, SingleChoiceSegmentedButtonRow, Text as ComposeText } from "@expo/ui/jetpack-compose";
import { defaultMinSize, fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Stack } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { AccountTile } from "@/components/account-tile";
import { HeroNumber } from "@/components/amount-text";
import { InlineFailure } from "@/components/form/inline-failure";
import { MaterialHost } from "@/components/material-host";
import { OutlinedDateField } from "@/components/material/outlined-date-field";
import { OutlinedSelectField, OutlinedTextField } from "@/components/material/outlined-field";
import { SaveBar } from "@/components/save-bar";
import { SheetHeaderIconButton } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import type { Account } from "@/data/accounts-core";
import { addLocalMonths, payDays, tomorrowLocal } from "@/domain/local-day";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

import { NewDebtSheets, present, useNewDebtForm } from "./new-debt-form";
import type { NewDebtProps } from "./new-debt-form";

const SUGGESTION_TILE = 24;
const PRESSED_ALPHA = 0.1;
const LABEL_FONT = { fontFamily: "GoogleSansFlex_500Medium", lineHeight: 16, textAlign: "center" } as const;
// "Sold on credit" wraps on a narrow phone, and each segment sizes to its own label.
const TWO_LINE_SEGMENT = [defaultMinSize({ minHeight: 50 })];

function selectValue(value: string) {
    return (
        <Text className="text-body text-m3-on-surface" numberOfLines={1}>
            {value}
        </Text>
    );
}

interface TheirSideFieldProps {
    amount: string;
    caption: string | null;
    ground: string;
    label: string;
    onPress: () => void;
}

function TheirSideField({ amount, caption, ground, label, onPress }: TheirSideFieldProps) {
    return (
        <OutlinedSelectField
            accessibilityValue={caption === null ? amount : `${amount}, ${caption}`}
            dropdown={false}
            ground={ground}
            label={label}
            onPress={onPress}
            value={
                <View className="flex-row items-center gap-3">
                    <Text className="text-body text-m3-on-surface flex-1" numberOfLines={1}>
                        {amount}
                    </Text>
                    {caption === null ? null : (
                        <Text className="text-caption text-m3-on-surface-variant tabular-nums" numberOfLines={1}>
                            {caption}
                        </Text>
                    )}
                </View>
            }
        />
    );
}

export function NewDebt(props: NewDebtProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const m3 = useMaterialColors();
    const { showCents } = useDisplaySettings().state;
    const form = useNewDebtForm(props);
    const { choice, currency, soldOnCredit, theirCurrency } = form;

    return (
        <View className="bg-m3-surface flex-1">
            {form.discard === null ? null : (
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.View>
                        <SheetHeaderIconButton
                            accessibilityLabel={t("debts.pushed.discard")}
                            destructive
                            icon={Delete02Icon}
                            onPress={form.discard}
                        />
                    </Stack.Toolbar.View>
                </Stack.Toolbar>
            )}

            <ScrollView
                contentContainerClassName="pb-6"
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
            >
                <View className="gap-4 px-4 pt-2">
                    <MaterialHost matchContents={{ vertical: true }}>
                        <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
                            {form.choices.map((option) => (
                                <SegmentedButton
                                    key={option.verb}
                                    modifiers={TWO_LINE_SEGMENT}
                                    onClick={() => {
                                        form.setSoldOnCredit(false);
                                        form.setVerb(option.verb);
                                    }}
                                    selected={!soldOnCredit && !form.verbUnset && option.verb === choice.verb}
                                >
                                    <SegmentedButton.Label>
                                        <ComposeText maxLines={2} style={LABEL_FONT}>
                                            {t(option.labelKey)}
                                        </ComposeText>
                                    </SegmentedButton.Label>
                                </SegmentedButton>
                            ))}
                            <SegmentedButton
                                modifiers={TWO_LINE_SEGMENT}
                                onClick={() => form.setSoldOnCredit(true)}
                                selected={soldOnCredit}
                            >
                                <SegmentedButton.Label>
                                    <ComposeText maxLines={2} style={LABEL_FONT}>
                                        {t("debts.verb.soldOnCredit")}
                                    </ComposeText>
                                </SegmentedButton.Label>
                            </SegmentedButton>
                        </SingleChoiceSegmentedButtonRow>
                    </MaterialHost>

                    <Pressable
                        accessibilityLabel={t("debts.a11y.amount")}
                        accessibilityRole="button"
                        className="items-center py-2 active:opacity-70"
                        onPress={() => present(form.amountSheet)}
                    >
                        <HeroNumber amount={form.amount} code={currency} showCents={showCents} sign="" still />
                    </Pressable>

                    <PayBackByField form={form} />
                    <View className="flex-row items-center gap-2">
                        <View className="flex-1">
                            <OutlinedTextField
                                ground={m3.surface}
                                keyboardType="decimal-pad"
                                label={t("debts.interest.title")}
                                onChangeText={form.setInterestRate}
                                placeholder={t("debts.interest.empty")}
                                returnKeyType="done"
                                value={form.interestRateText}
                            />
                        </View>
                        {form.interestSuffix ? <Text className="text-body text-m3-on-surface-variant">%</Text> : null}
                    </View>

                    <View>
                        <OutlinedTextField
                            autoCapitalize="words"
                            editable={form.lockedPerson === null}
                            ground={m3.surface}
                            label={form.personLabel}
                            onChangeText={form.setName}
                            placeholder={t("debts.field.personPlaceholder")}
                            returnKeyType="done"
                            value={form.lockedPerson?.name ?? form.name}
                        />
                        {form.suggestions.map((row) => (
                            <PersonSuggestion key={row.id} onPick={() => form.setName(row.name)} person={row} />
                        ))}
                    </View>

                    {soldOnCredit ? (
                        <OutlinedSelectField
                            accessibilityValue={form.category?.name ?? ""}
                            ground={m3.surface}
                            label={t("transaction.field.category")}
                            onPress={() => present(form.categorySheet)}
                            value={selectValue(form.category?.name ?? "")}
                        />
                    ) : (
                        <OutlinedSelectField
                            accessibilityValue={form.accountValue}
                            ground={m3.surface}
                            label={form.accountLabel}
                            onPress={() => present(form.accountSheet)}
                            value={selectValue(form.accountValue)}
                        />
                    )}
                    {form.pickCurrency ? (
                        <OutlinedSelectField
                            accessibilityValue={form.personCurrency}
                            ground={m3.surface}
                            label={t("debts.field.currency")}
                            onPress={() => present(form.currencySheet)}
                            value={selectValue(form.personCurrency)}
                        />
                    ) : null}
                    {theirCurrency === null ? null : (
                        <TheirSideField
                            amount={formatAmount(form.theirAmount, theirCurrency, true, language)}
                            caption={form.rateCaption}
                            ground={m3.surface}
                            label={t("debts.field.theirSide", { currency: theirCurrency })}
                            onPress={() => present(form.theirSheet)}
                        />
                    )}
                    {form.before ? null : (
                        <OutlinedDateField
                            zone={form.zone}
                            ground={m3.surface}
                            label={t("debts.field.date")}
                            onChange={form.setDate}
                            range={{ end: new Date(form.nowMs) }}
                            value={form.date}
                            withTime
                        />
                    )}
                    {form.before ? null : (
                        <OutlinedTextField
                            ground={m3.surface}
                            label={t("debts.field.note")}
                            onChangeText={form.setNote}
                            placeholder={t("debts.field.notePlaceholder")}
                            returnKeyType="done"
                            value={form.note}
                        />
                    )}
                    <InlineFailure message={form.failure} />
                </View>
            </ScrollView>
            <SaveBar busy={form.busy} disabled={!form.canSave} label={t("common.save")} onPress={form.onSave} />

            <NewDebtSheets form={form} />
        </View>
    );
}

function PayBackByField({ form }: { form: ReturnType<typeof useNewDebtForm> }) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const label = t("debts.plan.payBackBy");
    const shortcuts = [
        { date: payDays(form.nowMs, form.zone).monthEnd, label: t("debts.interest.endOfMonth") },
        { date: addLocalMonths(form.nowMs, 3, form.zone), label: t("debts.interest.threeMonths") },
    ];
    const chips = (
        <View className="flex-row justify-end gap-4">
            {shortcuts.map((shortcut) => (
                <Pressable
                    accessibilityLabel={shortcut.label}
                    accessibilityRole="button"
                    key={shortcut.label}
                    onPress={() => form.choosePayBackBy(shortcut.date)}
                >
                    <Text className="font-sans-medium text-caption text-m3-primary py-1">{shortcut.label}</Text>
                </Pressable>
            ))}
        </View>
    );
    if (form.payBackBy === null) {
        const empty = t("debts.interest.pickDate");
        return (
            <View>
                <OutlinedSelectField
                    accessibilityValue={empty}
                    dropdown={false}
                    ground={m3.surface}
                    label={label}
                    onPress={form.openPayBackBy}
                    value={
                        <Text className="text-body text-m3-on-surface-variant" numberOfLines={1}>
                            {empty}
                        </Text>
                    }
                />
                {chips}
            </View>
        );
    }
    return (
        <View>
            <OutlinedDateField
                zone={form.zone}
                ground={m3.surface}
                label={label}
                onChange={form.setPayBackBy}
                range={{ start: tomorrowLocal(form.nowMs, form.zone) }}
                trailing={
                    <Pressable
                        accessibilityLabel={t("debts.plan.remove")}
                        accessibilityRole="button"
                        android_ripple={{ borderless: true, color: withAlpha(m3.onSurface, PRESSED_ALPHA), radius: 20 }}
                        className="size-12 items-center justify-center"
                        onPress={() => form.setPayBackBy(null)}
                    >
                        <HugeiconsIcon color={m3.onSurfaceVariant} icon={Cancel01Icon} size={24} />
                    </Pressable>
                }
                value={form.payBackBy}
            />
            {chips}
        </View>
    );
}

function PersonSuggestion({ onPick, person }: { onPick: () => void; person: Account }) {
    const m3 = useMaterialColors();
    return (
        <Pressable
            accessibilityLabel={person.name}
            accessibilityRole="button"
            android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
            className="min-h-12 flex-row items-center gap-3 px-4"
            onPress={onPick}
        >
            <AccountTile account={person} radius={6} size={SUGGESTION_TILE} />
            <Text className="text-body text-m3-primary flex-1" numberOfLines={1}>
                {person.name}
            </Text>
        </Pressable>
    );
}
