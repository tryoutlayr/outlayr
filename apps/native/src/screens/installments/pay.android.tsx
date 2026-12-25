import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { HeroNumber } from "@/components/amount-text";
import { FilledButton } from "@/components/filled-button";
import { InlineFailure } from "@/components/form/inline-failure";
import { OutlinedDateField } from "@/components/material/outlined-date-field";
import { OutlinedSelectField } from "@/components/material/outlined-field";
import { MonoLabel } from "@/components/mono-label";
import { SheetHeader, SheetHeaderIconButton } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { useTranslation } from "@/i18n/context";
import { useMaterialColors } from "@/theme/use-material-colors";

import { PaidRows, SourceChooser, usePayEntry, usePayForm } from "./pay-form";
import type { PayFormProps } from "./pay-form";

function fieldValue(value: string) {
    return (
        <Text className="text-body text-m3-on-surface" numberOfLines={1}>
            {value}
        </Text>
    );
}

/** Not pinned to the foot: a sheet is as tall as its largest detent, so it would rest off screen. */
export function PayInstallment({ all, fromPush, planId }: { all: boolean; fromPush?: string; planId: string }) {
    const props = usePayEntry(planId, all, fromPush);
    return props === null ? null : <PayForm {...props} />;
}

function PayForm(props: PayFormProps) {
    const nowMs = useNow();
    const zone = useLedgerZone(useDatabase());
    const { accounts, account, alreadyPaid, sources } = props;
    const t = useTranslation();
    const m3 = useMaterialColors();
    const insets = useSafeAreaInsets();
    const {
        accountName,
        amount,
        applyFrom,
        busy,
        canPay,
        confirm,
        converted,
        ctaLabel,
        date,
        discard,
        failure,
        forLabel,
        from,
        fromLabel,
        minorUnits,
        money,
        padRef,
        padText,
        paidLabel,
        pickFrom,
        pickPaid,
        pickingFrom,
        plan,
        setDate,
        setPadText,
        setPickingFrom,
    } = usePayForm(props);
    const payTitle = account ? t("installments.pay.to", { account: account.name }) : undefined;

    return (
        <View className="bg-m3-surface-container-low flex-1">
            <SheetHeader
                onClose={pickingFrom ? () => setPickingFrom(false) : undefined}
                title={pickingFrom ? t("installments.from") : payTitle}
            >
                {discard === null || pickingFrom ? null : (
                    <SheetHeaderIconButton
                        accessibilityLabel={t("debts.pushed.discard")}
                        destructive
                        icon={Delete02Icon}
                        onPress={discard}
                    />
                )}
            </SheetHeader>
            <ScrollView
                className="flex-1"
                contentContainerStyle={{ paddingBottom: insets.bottom + 16, paddingHorizontal: 16 }}
            >
                {pickingFrom ? (
                    <View>
                        <SourceChooser
                            accountName={accountName}
                            amount={amount}
                            applyFrom={applyFrom}
                            date={date}
                            from={from}
                            onPickFrom={pickFrom}
                            sources={sources}
                            toCurrency={plan.currency}
                        />
                        {alreadyPaid.length === 0 ? null : (
                            <>
                                <MonoLabel accessibilityRole="header" className="pt-4 pb-1.5">
                                    {t("installments.from.alreadyPaid")}
                                </MonoLabel>
                                <PaidRows
                                    accounts={accounts}
                                    alreadyPaid={alreadyPaid}
                                    applyFrom={applyFrom}
                                    money={money}
                                    onPickPaid={pickPaid}
                                    paidLabel={paidLabel}
                                />
                            </>
                        )}
                    </View>
                ) : (
                    <View className="gap-4">
                        {applyFrom === null ? (
                            <Pressable
                                accessibilityLabel={t("installments.cuota.amount")}
                                accessibilityRole="button"
                                className="items-center gap-1 py-2 active:opacity-70"
                                onPress={() => padRef.current?.present()}
                            >
                                <HeroNumber amount={amount} code={plan.currency} showCents sign="" still />
                                <Text className="text-body text-m3-on-surface-variant text-center" numberOfLines={1}>
                                    {forLabel}
                                </Text>
                                {converted ? (
                                    <Text className="text-caption text-m3-on-surface-variant tabular-nums">
                                        {converted}
                                    </Text>
                                ) : null}
                            </Pressable>
                        ) : (
                            <View className="items-center gap-1 py-2">
                                <HeroNumber amount={amount} code={plan.currency} showCents sign="" still />
                                <Text className="text-body text-m3-on-surface-variant text-center" numberOfLines={1}>
                                    {forLabel}
                                </Text>
                            </View>
                        )}
                        <OutlinedSelectField
                            accessibilityValue={fromLabel}
                            dropdown={false}
                            ground={m3.surfaceContainerLow}
                            label={t("installments.from")}
                            onPress={() => setPickingFrom(true)}
                            value={fieldValue(fromLabel)}
                        />
                        {applyFrom === null ? (
                            <OutlinedDateField
                                zone={zone}
                                ground={m3.surfaceContainerLow}
                                label={t("installments.pay.date")}
                                onChange={setDate}
                                range={{ end: new Date(nowMs) }}
                                value={date}
                                withTime
                            />
                        ) : null}
                        <View className="pt-2">
                            <InlineFailure message={failure} />
                            <FilledButton busy={busy} disabled={busy || !canPay} label={ctaLabel} onPress={confirm} />
                        </View>
                    </View>
                )}
            </ScrollView>

            <AmountEntrySheet
                code={plan.currency}
                minorUnits={minorUnits}
                onChange={setPadText}
                onDone={() => padRef.current?.dismiss()}
                ref={padRef}
                value={padText}
            />
        </View>
    );
}
