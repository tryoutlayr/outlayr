import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import RepeatIcon from "@hugeicons-pro/core-stroke-rounded/RepeatIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Button } from "panelui-native/components/button";
import { Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { AccountTile } from "@/components/account-tile";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import type { Account } from "@/data/accounts-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { formatTargetDate } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

interface BalanceRowProps {
    bold?: boolean;
    label: string;
    value: string;
}

function BalanceRow({ bold = false, label, value }: BalanceRowProps) {
    return (
        <View className="border-border flex-row items-center justify-between gap-3 border-b py-3.5">
            <Text className={bold ? "font-sans-semibold text-body text-foreground" : "text-body text-muted"}>
                {label}
            </Text>
            <Text
                className={
                    bold
                        ? "font-sans-semibold text-body text-foreground tabular-nums"
                        : "text-body text-foreground tabular-nums"
                }
            >
                {value}
            </Text>
        </View>
    );
}

export function LoanSplitLine({
    currency,
    interest,
    principal,
}: {
    currency: string;
    interest: number;
    principal: number;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    // SAFETY: useColors casts the same hook's ordered values; both names are theme variables in global.css.
    const [principalColor, interestColor] = useCSSVariable(["--color-chart-2", "--color-chart-4"]) as [string, string];
    const total = Math.max(0, principal) + Math.max(0, interest);
    const principalShare = total > 0 ? Math.max(0, principal) / total : 0;
    const money = (amount: number) => formatAmount(amount, currency, showCents, language);

    return (
        <View className="gap-2">
            <View className="flex-row items-center justify-between gap-3">
                <Text className="font-sans-semibold text-body text-foreground tabular-nums">
                    {t("loans.split.principal", { amount: money(principal) })}
                </Text>
                <Text className="font-sans-semibold text-body text-foreground tabular-nums">
                    {t("loans.split.interest", { amount: money(interest) })}
                </Text>
            </View>
            <View className="bg-border h-[6px] flex-row overflow-hidden rounded-full">
                <View style={{ backgroundColor: principalColor, width: `${principalShare * 100}%` }} />
                <View style={{ backgroundColor: interestColor, flex: 1 }} />
            </View>
        </View>
    );
}

export interface LoanPaymentBodyProps {
    amount: number;
    busy?: boolean;
    canPay?: boolean;
    ctaLabel: string;
    disabledReason?: string | null;
    currency: string;
    footnote: string | null;
    interest: number;
    loanName: string;
    newBalance: number;
    onCta: () => void;
    onPickPayer?: () => void;
    owed: number;
    payer: Account | null;
    payerDate: Date;
    payerTitle?: string;
    paymentNumber: number;
    paymentTotal: number;
    principal: number;
}

export function LoanPaymentBody({
    amount,
    busy = false,
    canPay = true,
    ctaLabel,
    currency,
    disabledReason = null,
    footnote,
    interest,
    loanName,
    newBalance,
    onCta,
    onPickPayer,
    owed,
    payer,
    payerDate,
    payerTitle,
    paymentNumber,
    paymentTotal,
    principal,
}: LoanPaymentBodyProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const zone = useLedgerZone(useDatabase());
    const { showCents } = useDisplaySettings().state;
    const money = (value: number) => formatAmount(value, currency, showCents, language);
    const payerName = payer?.name ?? null;
    const title = payerTitle ?? payerName ?? t("loans.field.paidFrom");
    const dateText = formatTargetDate(payerDate, language, zone);
    const detail = payerName === null || title === payerName ? dateText : `${payerName} · ${dateText}`;

    const payerRow = (
        <>
            {payer === null ? null : <AccountTile account={payer} size={28} />}
            <View className="min-w-0 flex-1">
                <Text className="font-sans-semibold text-body text-foreground" numberOfLines={1}>
                    {title}
                </Text>
                <Text className="text-muted text-subtitle" numberOfLines={1}>
                    {detail}
                </Text>
            </View>
            <Text className="font-sans-medium text-body text-foreground tabular-nums">{`-${money(amount)}`}</Text>
            {onPickPayer === undefined ? null : (
                <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            )}
        </>
    );

    return (
        <View className="gap-3 px-5 pb-2">
            {onPickPayer === undefined ? (
                <View className="border-border flex-row items-center gap-3 border-b py-3.5">{payerRow}</View>
            ) : (
                <Pressable
                    accessibilityRole="button"
                    className="border-border flex-row items-center gap-3 border-b py-3.5 active:opacity-60"
                    onPress={onPickPayer}
                >
                    {payerRow}
                </Pressable>
            )}

            <View className="border-border flex-row items-center gap-3 border-b py-3.5">
                <HugeiconsIcon color={colors.tint} icon={RepeatIcon} size={22} strokeWidth={2} />
                <View className="min-w-0 flex-1">
                    <Text className="font-sans-semibold text-body text-foreground" numberOfLines={1}>
                        {loanName}
                    </Text>
                    <Text className="text-muted text-subtitle" numberOfLines={1}>
                        {t("loans.installment.paymentOf", { n: paymentNumber, total: paymentTotal })}
                    </Text>
                </View>
                <Text className="font-sans-medium text-body text-foreground tabular-nums">{money(amount)}</Text>
            </View>

            <View className="pt-2">
                <LoanSplitLine currency={currency} interest={interest} principal={principal} />
            </View>

            <View>
                <BalanceRow label={t("loans.pay.currentBalance")} value={money(owed)} />
                <BalanceRow bold label={t("loans.pay.newBalance")} value={money(newBalance)} />
            </View>

            {footnote === null ? null : <Text className="text-muted text-subtitle leading-snug">{footnote}</Text>}

            {disabledReason === null ? null : (
                <Text accessibilityLiveRegion="polite" className="text-danger text-subtitle leading-snug">
                    {disabledReason}
                </Text>
            )}

            <Button
                accessibilityLabel={ctaLabel}
                accessibilityRole="button"
                accessible
                className="mt-2 rounded-full"
                disabled={busy || !canPay}
                fullWidth
                onPress={onCta}
                size="lg"
                variant="primary"
            >
                {ctaLabel}
            </Button>
        </View>
    );
}
