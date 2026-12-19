import { BottomSheetModal, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { splitLoanPayment } from "@outlayr/money/loan";
import { roundMoney } from "@outlayr/money/round";
import * as Cause from "effect/Cause";
import { useRef, useState } from "react";
import type { Ref } from "react";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import type { Account } from "@/data/accounts-core";
import type { LoanView } from "@/data/loans";
import { useNow } from "@/data/use-now";
import { formatAmount } from "@/domain/money";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useLanguage, useTranslation } from "@/i18n/context";
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { recordLoanPaymentCommand } from "@/state/loans-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { LoanPaymentBody } from "./payment-body";

interface LoanPaySheetProps {
    initialPayerId: string | null;
    onClose: () => void;
    payerAccounts: readonly Account[];
    ref?: Ref<BottomSheetModal>;
    view: LoanView;
}

export function LoanPaySheet({ initialPayerId, onClose, payerAccounts, ref, view }: LoanPaySheetProps) {
    const sheetSurface = useSheetSurface();
    const sheetBottom = useSheetBottomPadding(28);
    const [presentation, setPresentation] = useState(0);

    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: sheetSurface }}
            enableDynamicSizing
            enablePanDownToClose
            onDismiss={() => setPresentation((count) => count + 1)}
            ref={ref}
        >
            <SheetGestureRoot style={{}}>
                <BottomSheetView style={{ paddingBottom: sheetBottom }}>
                    <LoanPayBody
                        initialPayerId={initialPayerId}
                        key={presentation}
                        onClose={onClose}
                        payerAccounts={payerAccounts}
                        view={view}
                    />
                </BottomSheetView>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}

function LoanPayBody({ initialPayerId, onClose, payerAccounts, view }: Omit<LoanPaySheetProps, "ref">) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const nowMs = useNow();
    const haptics = useHaptics();
    const createAccount = useCreateAccount();
    const pickerRef = useRef<BottomSheetModal>(null);
    const [payerId, setPayerId] = useState<string | null>(() => initialPayerId ?? payerAccounts[0]?.id ?? null);
    const [busy, setBusy] = useState(false);

    const recordPayment = useAtomAction(
        recordLoanPaymentCommand,
        {
            onFailure: (cause: Cause.Cause<unknown>) => {
                console.error("Failed to pay the loan", Cause.squash(cause));
                haptics("error");
                setBusy(false);
                notifyFailure({ title: t("accounts.error.saveFailed") });
            },
            onSuccess: () => {
                haptics("success");
                setBusy(false);
                onClose();
            },
        },
        SILENT
    );

    const { next } = view.standing;
    if (next === null) {
        return null;
    }
    const payer = payerAccounts.find((account) => account.id === payerId) ?? null;
    const split = splitLoanPayment(view.owed, view.terms.annualRate, next.amount, view.decimals);
    const newBalance = roundMoney(Math.max(0, view.owed - split.principal), view.decimals);
    const money = (value: number) => formatAmount(value, view.account.currency, showCents, language);
    const pay = () => {
        if (busy || payer === null || split.principal <= 0) {
            return;
        }
        setBusy(true);
        recordPayment({
            amount: next.amount,
            date: new Date(nowMs),
            db,
            fromAccountId: payer.id,
            loanId: view.account.id,
        });
    };

    return (
        <>
            {payer === null ? null : (
                <LoanPaymentBody
                    amount={next.amount}
                    busy={busy}
                    canPay={split.principal > 0}
                    ctaLabel={t("loans.action.pay")}
                    currency={view.account.currency}
                    footnote={split.interest > 0 ? t("loans.pay.footnote", { interest: money(split.interest) }) : null}
                    interest={split.interest}
                    loanName={view.account.name}
                    newBalance={newBalance}
                    onCta={pay}
                    onPickPayer={() => pickerRef.current?.present()}
                    owed={view.owed}
                    payer={payer}
                    payerDate={new Date(nowMs)}
                    paymentNumber={next.number}
                    paymentTotal={view.terms.termMonths}
                    principal={split.principal}
                />
            )}
            <AccountPickerSheet
                accounts={[...payerAccounts]}
                allowNone={false}
                db={db}
                onCreate={createAccount}
                onSelect={(account) => {
                    if (account !== null) {
                        setPayerId(account.id);
                    }
                }}
                ref={pickerRef}
                selectedId={payer?.id ?? null}
            />
        </>
    );
}
