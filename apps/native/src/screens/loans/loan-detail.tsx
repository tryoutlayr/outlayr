import RepeatIcon from "@hugeicons-pro/core-stroke-rounded/RepeatIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LoanInstallment } from "@outlayr/money/loan";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { HeroNumber } from "@/components/amount-text";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import type { LoanView } from "@/data/loans";
import { formatFeeRate } from "@/domain/card-fee";
import { formatSentenceDate, formatTargetDate } from "@/domain/dates";
import { relativeLoanDue } from "@/domain/loan-display";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { LoanSplitLine } from "./payment-body";

interface LoanTimelineRowProps {
    currency: string;
    first?: boolean;
    installment: LoanInstallment;
    last?: boolean;
    payment: number;
    total: number;
    zone: LedgerZone;
}

export function LoanTimelineRow({
    currency,
    first = false,
    installment,
    last = false,
    payment,
    total,
    zone,
}: LoanTimelineRowProps) {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const paid = installment.status === "paid";
    const next = installment.status === "next";
    const date = formatTargetDate(installment.due, language, zone);
    let subtitle = t("loans.installment.payment", { n: installment.number });
    if (next) {
        subtitle = `${t("loans.installment.paymentOf", { n: installment.number, total })} · ${t("loans.installment.next")}`;
    } else if (paid) {
        subtitle = `${t("loans.installment.payment", { n: installment.number })} · ${t("loans.installment.paid")}`;
    }
    const { paymentId } = installment;
    const canOpen = paid && paymentId !== null;
    let dotClass = "border-subtle size-[11px] rounded-full border-[1.5px]";
    if (next) {
        dotClass = "bg-tint size-[11px] rounded-full";
    } else if (paid) {
        dotClass = "bg-income size-[11px] rounded-full";
    }
    const row = (
        <>
            <View className="w-4 items-center self-stretch">
                <View className="bg-border absolute w-[1.5px]" style={{ bottom: last ? 18 : 0, top: first ? 18 : 0 }} />
                <View className={dotClass} style={{ marginTop: 5 }} />
            </View>
            <View className="border-border min-w-0 flex-1 flex-row items-start gap-3 border-b py-3">
                <View className="min-w-0 flex-1 gap-0.5">
                    <Text className={next ? "font-sans-semibold text-body text-tint" : "text-body text-foreground"}>
                        {date}
                    </Text>
                    <Text className={next ? "text-tint text-subtitle" : "text-muted text-subtitle"}>{subtitle}</Text>
                </View>
                <Text className="font-sans-medium text-body text-foreground tabular-nums">
                    {formatAmount(payment, currency, showCents, language)}
                </Text>
            </View>
        </>
    );

    if (!canOpen) {
        return <View className="flex-row gap-3">{row}</View>;
    }
    return (
        <Pressable
            accessibilityRole="button"
            className="flex-row gap-3 active:opacity-60"
            onPress={() => router.push(`/transactions/transfers/${paymentId}`)}
        >
            {row}
        </Pressable>
    );
}

export function LoanDetailHeader({
    nowMs,
    onPay,
    payerName,
    view,
}: {
    nowMs: number;
    onPay: () => void;
    payerName: string | null;
    view: LoanView;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const { showCents } = useDisplaySettings().state;
    const { account, owed, standing, zone } = view;
    const { next } = standing;
    const { paidOff } = standing;
    const money = (value: number) => formatAmount(value, account.currency, showCents, language);
    const lender = account.loanLender?.trim() ?? "";
    const rate = account.interestRate;
    const rateText = rate === null ? null : formatFeeRate(rate, language);
    let subtitle: string | null = null;
    if (lender !== "" && rateText !== null) {
        subtitle = t("loans.header.rate", { lender, rate: rateText });
    } else if (rateText !== null) {
        subtitle = t("loans.header.rateOnly", { rate: rateText });
    } else if (lender !== "") {
        subtitle = lender;
    }
    let payerLine: string | null = null;
    if (payerName !== null) {
        payerLine = account.loanAutopay ? t("loans.header.autopay", { account: payerName }) : payerName;
    }
    let primary: ReactNode = null;
    if (paidOff) {
        primary = <Text className="font-sans-semibold text-title text-foreground">{t("loans.paidOff")}</Text>;
    } else if (next !== null) {
        primary = (
            <>
                <View className="flex-row items-start justify-between gap-3">
                    <Text className="font-sans-semibold text-title text-foreground">
                        {formatSentenceDate(next.due, language, zone)}
                    </Text>
                    <Text className="font-sans-semibold text-subtitle text-tint">
                        {relativeLoanDue(t, next.due, nowMs, zone)}
                    </Text>
                </View>
                <View className="flex-row items-center justify-between gap-3">
                    <HeroNumber amount={next.amount} code={account.currency} showCents={showCents} sign="" />
                    <Pressable
                        accessibilityLabel={t("loans.action.pay")}
                        accessibilityRole="button"
                        className="bg-tint h-11 items-center justify-center rounded-full px-6 active:opacity-80"
                        onPress={onPay}
                    >
                        <Text className="font-sans-semibold text-body text-accent-foreground">
                            {t("loans.action.pay")}
                        </Text>
                    </Pressable>
                </View>
            </>
        );
    }

    return (
        <View className="gap-3 pt-4">
            {primary}
            {payerLine === null ? null : (
                <View className="flex-row items-center gap-1.5">
                    <HugeiconsIcon color={colors.muted} icon={RepeatIcon} size={14} strokeWidth={2} />
                    <Text className="text-muted text-subtitle">{payerLine}</Text>
                </View>
            )}
            {!paidOff && next !== null ? (
                <LoanSplitLine currency={account.currency} interest={next.interest} principal={next.principal} />
            ) : null}
            <View className="border-border border-b">
                <View className="flex-row items-start justify-between gap-3 py-3">
                    <View className="min-w-0 flex-1 gap-0.5">
                        <Text className="text-body text-foreground">{t("loans.field.balanceLeft")}</Text>
                        {subtitle === null ? null : <Text className="text-muted text-subtitle">{subtitle}</Text>}
                    </View>
                    <Text className="font-sans-medium text-body text-foreground tabular-nums">{money(owed)}</Text>
                </View>
            </View>
            <View className="border-border flex-row items-center justify-between gap-3 border-b py-3">
                <Text className="text-body text-foreground">{t("loans.field.lastPayment")}</Text>
                <Text className="text-body text-foreground tabular-nums">
                    {formatTargetDate(standing.lastDue, language, zone)}
                </Text>
            </View>
        </View>
    );
}

function previewIndices(count: number, nextIndex: number): number[] {
    if (count === 0) {
        return [];
    }
    if (nextIndex >= 0) {
        const start = Math.max(0, nextIndex - 2);
        const end = Math.min(count, nextIndex + 3);
        return Array.from({ length: end - start }, (_, offset) => end - 1 - offset);
    }
    const start = Math.max(0, count - 5);
    return Array.from({ length: count - start }, (_, offset) => count - 1 - offset);
}

export function LoanSchedulePreview({ onSeeAll, view }: { onSeeAll: () => void; view: LoanView }) {
    const t = useTranslation();
    const { account, standing, terms, zone } = view;
    const nextIndex = standing.installments.findIndex((row) => row.status === "next");
    const indices = previewIndices(standing.installments.length, nextIndex);
    const visible = indices.flatMap((index) => {
        const row = standing.installments[index];
        return row === undefined ? [] : [{ row, index }];
    });

    return (
        <View className="w-full gap-2 pt-7">
            <View className="flex-row items-center justify-between gap-3">
                <Text accessibilityRole="header" className="font-sans-semibold text-title text-foreground">
                    {t("loans.schedule.title")}
                </Text>
                <Pressable accessibilityRole="button" className="active:opacity-60" hitSlop={8} onPress={onSeeAll}>
                    <Text className="font-sans-semibold text-subtitle text-tint">{t("loans.schedule.seeAll")}</Text>
                </Pressable>
            </View>
            <View className="bg-foreground h-[1.5px]" />
            {visible.map(({ row }, position) => (
                <LoanTimelineRow
                    currency={account.currency}
                    first={position === 0}
                    installment={row}
                    key={row.number}
                    last={position === visible.length - 1}
                    payment={terms.payment}
                    total={terms.termMonths}
                    zone={zone}
                />
            ))}
        </View>
    );
}
