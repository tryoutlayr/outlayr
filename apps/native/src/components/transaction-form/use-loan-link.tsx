import { BottomSheetModal, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import RepeatIcon from "@hugeicons-pro/core-stroke-rounded/RepeatIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { splitLoanPayment } from "@outlayr/money/loan";
import { roundMoney } from "@outlayr/money/round";
import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { AccountTile } from "@/components/account-tile";
import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { useLinkableLoans, useLoanState } from "@/data/loans";
import type { Transaction } from "@/data/transactions-core";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { formatSentenceDate, formatTargetDate } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useLanguage, useTranslation } from "@/i18n/context";
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { LoanPaymentBody } from "@/screens/loans/payment-body";
import { SILENT } from "@/state/atom-command";
import { linkExpenseToLoanCommand } from "@/state/loans-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

interface ExpensePayerRowProps {
    account: Account | null;
    date: Date;
    entry: Transaction;
    title: string;
}

function ExpensePayerRow({ account, date, entry, title }: ExpensePayerRowProps) {
    const { language } = useLanguage();
    const zone = useLedgerZone(useDatabase());
    const { showCents } = useDisplaySettings().state;
    const currency = entry.currency ?? account?.currency ?? "USD";
    const dateText = formatTargetDate(date, language, zone);
    const detail = account === null ? dateText : `${account.name} · ${dateText}`;
    return (
        <View className="border-border flex-row items-center gap-3 border-b py-3.5">
            {account === null ? null : <AccountTile account={account} size={28} />}
            <View className="min-w-0 flex-1">
                <Text className="font-sans-semibold text-body text-foreground" numberOfLines={1}>
                    {title}
                </Text>
                <Text className="text-muted text-subtitle" numberOfLines={1}>
                    {detail}
                </Text>
            </View>
            <Text className="font-sans-medium text-body text-foreground tabular-nums">
                {`-${formatAmount(entry.amount, currency, showCents, language)}`}
            </Text>
        </View>
    );
}

interface LoanChooseRowProps {
    db: Database;
    loan: Account;
    nowMs: number;
    onPick: () => void;
}

function LoanChooseRow({ db, loan, nowMs, onPick }: LoanChooseRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const { showCents } = useDisplaySettings().state;
    const view = useLoanState(db, loan, nowMs);
    const next = view?.standing.next ?? null;
    const detail =
        next === null || view === null
            ? t("loans.paidOff")
            : `${t("loans.installment.payment", { n: next.number })} · ${formatSentenceDate(
                  next.due,
                  language,
                  view.zone
              )}`;
    return (
        <Pressable
            accessibilityRole="button"
            className="border-border flex-row items-center gap-3 border-b py-3.5 active:opacity-60"
            onPress={onPick}
        >
            <HugeiconsIcon color={colors.tint} icon={RepeatIcon} size={20} strokeWidth={2} />
            <View className="min-w-0 flex-1 gap-0.5">
                <Text className="font-sans-semibold text-body text-foreground" numberOfLines={1}>
                    {loan.name}
                </Text>
                <Text className="text-muted text-subtitle" numberOfLines={1}>
                    {detail}
                </Text>
            </View>
            {next === null ? null : (
                <Text className="text-body text-foreground tabular-nums">
                    {formatAmount(next.amount, loan.currency, showCents, language)}
                </Text>
            )}
            <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}

interface ChooseLoanSheetProps {
    db: Database;
    entry: Transaction;
    loans: readonly Account[];
    nowMs: number;
    onCancel: () => void;
    onPick: (loanId: string) => void;
}

function ChooseLoanSheet({ db, entry, loans, nowMs, onCancel, onPick }: ChooseLoanSheetProps) {
    const t = useTranslation();
    const accounts = useAccounts(db);
    const from = accounts.find((account) => account.id === entry.accountId) ?? null;
    const title = entry.note.trim() || from?.name || "";
    return (
        <View className="gap-3 px-5">
            <Text accessibilityRole="header" className="font-sans-semibold text-title text-foreground">
                {t("loans.link.choose")}
            </Text>
            <View className="bg-foreground h-[1.5px]" />
            <ExpensePayerRow account={from} date={entry.date} entry={entry} title={title} />
            {loans.map((loan) => (
                <LoanChooseRow db={db} key={loan.id} loan={loan} nowMs={nowMs} onPick={() => onPick(loan.id)} />
            ))}
            <View className="pt-2">
                <Button className="rounded-full" fullWidth onPress={onCancel} size="lg" variant="secondary">
                    {t("common.cancel")}
                </Button>
            </View>
        </View>
    );
}

interface LinkLoanConfirmProps {
    db: Database;
    entry: Transaction;
    loan: Account;
    nowMs: number;
    onLinked: (loanId: string) => void;
}

function LinkLoanConfirm({ db, entry, loan, nowMs, onLinked }: LinkLoanConfirmProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const haptics = useHaptics();
    const { showCents } = useDisplaySettings().state;
    const accounts = useAccounts(db);
    const view = useLoanState(db, loan, nowMs);
    const [busy, setBusy] = useState(false);

    const link = useAtomAction(
        linkExpenseToLoanCommand,
        {
            onFailure: (cause: Cause.Cause<unknown>) => {
                console.error("Failed to link the expense to the loan", Cause.squash(cause));
                haptics("error");
                setBusy(false);
                notifyFailure({ title: t("accounts.error.saveFailed") });
            },
            onSuccess: () => {
                haptics("success");
                onLinked(loan.id);
            },
        },
        SILENT
    );

    if (view === null) {
        return null;
    }
    const from = accounts.find((account) => account.id === entry.accountId) ?? null;
    if (from === null) {
        return null;
    }
    const { next } = view.standing;
    const paymentNumber = next?.number ?? view.standing.paidCount + 1;
    const currency = entry.currency ?? loan.currency;
    const split = splitLoanPayment(view.owed, view.terms.annualRate, entry.amount, view.decimals);
    const newBalance = roundMoney(Math.max(0, view.owed - split.principal), view.decimals);
    const overBalance =
        roundMoney(split.principal + split.interest, view.decimals) !== roundMoney(entry.amount, view.decimals);
    const footnote =
        split.interest > 0
            ? t("loans.link.footnote", {
                  account: from.name,
                  interest: formatAmount(split.interest, currency, showCents, language),
              })
            : t("loans.link.balanceFootnote", { account: from.name });
    const cta = () => {
        if (busy) {
            return;
        }
        setBusy(true);
        link({ db, loanId: loan.id, transactionId: entry.id });
    };

    return (
        <View className="gap-3">
            <View className="gap-3 px-5">
                <Text accessibilityRole="header" className="font-sans-semibold text-title text-foreground">
                    {t("loans.link.action")}
                </Text>
                <View className="bg-foreground h-[1.5px]" />
            </View>
            <LoanPaymentBody
                amount={entry.amount}
                busy={busy}
                canPay={split.principal > 0 && !overBalance}
                ctaLabel={t("loans.link.action")}
                currency={currency}
                disabledReason={overBalance ? t("loans.link.overBalance") : null}
                footnote={footnote}
                interest={split.interest}
                loanName={loan.name}
                newBalance={newBalance}
                onCta={cta}
                owed={view.owed}
                payer={from}
                payerDate={entry.date}
                payerTitle={entry.note.trim() || from.name}
                paymentNumber={paymentNumber}
                paymentTotal={view.terms.termMonths}
                principal={split.principal}
            />
        </View>
    );
}

type Stage = "closed" | "choose" | "confirm";

export function useLoanLink(db: Database, entry: Transaction | null, handOff?: (href: Href) => void) {
    const t = useTranslation();
    const router = useRouter();
    const colors = useColors();
    const nowMs = useNow();
    const sheetSurface = useSheetSurface();
    const sheetBottom = useSheetBottomPadding(28);
    const sheetRef = useRef<BottomSheetModal>(null);
    const [stage, setStage] = useState<Stage>("closed");
    const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
    const loans = useLinkableLoans(db, entry);
    const selectedLoan = selectedLoanId === null ? null : (loans.find((loan) => loan.id === selectedLoanId) ?? null);

    if (entry === null || loans.length === 0) {
        return { row: null, sheet: null };
    }

    const open = () => {
        if (loans.length === 1) {
            setSelectedLoanId(loans[0]?.id ?? null);
            setStage("confirm");
        } else {
            setSelectedLoanId(null);
            setStage("choose");
        }
        sheetRef.current?.present();
    };

    const row = (
        <Pressable
            accessibilityLabel={t("loans.link.row")}
            accessibilityRole="button"
            className="border-border flex-row items-center gap-2.5 border-t border-b py-3.5 active:opacity-60"
            onPress={open}
        >
            <HugeiconsIcon color={colors.tint} icon={RepeatIcon} size={20} strokeWidth={2} />
            <Text className="font-sans-medium text-body text-tint flex-1">{t("loans.link.row")}</Text>
            <HugeiconsIcon color={colors.muted} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );

    const sheet = (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: sheetSurface }}
            enableDynamicSizing
            enablePanDownToClose
            onDismiss={() => setStage("closed")}
            ref={sheetRef}
        >
            <SheetGestureRoot style={{}}>
                <BottomSheetView style={{ paddingBottom: sheetBottom }}>
                    {stage === "choose" ? (
                        <ChooseLoanSheet
                            db={db}
                            entry={entry}
                            loans={loans}
                            nowMs={nowMs}
                            onCancel={() => sheetRef.current?.dismiss()}
                            onPick={(loanId) => {
                                setSelectedLoanId(loanId);
                                setStage("confirm");
                            }}
                        />
                    ) : null}
                    {stage === "confirm" && selectedLoan !== null ? (
                        <LinkLoanConfirm
                            db={db}
                            entry={entry}
                            loan={selectedLoan}
                            nowMs={nowMs}
                            onLinked={(loanId) => {
                                sheetRef.current?.dismiss();
                                const href: Href = {
                                    params: { accountId: loanId },
                                    pathname: "/accounts/[accountId]",
                                };
                                if (handOff === undefined) {
                                    router.replace(href);
                                } else {
                                    handOff(href);
                                }
                            }}
                        />
                    ) : null}
                </BottomSheetView>
            </SheetGestureRoot>
        </BottomSheetModal>
    );

    return { row, sheet };
}
