import { useOnChange, useOnUnmount } from "@outlayr/shared/lifecycle";
import { Dialog } from "panelui-web/dialog";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Pick } from "@/components/ui/pick";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";

/** One line of a drawer: the label on the left and a control with no box on the right. */
export const QUIET_ROW = "grid! min-h-11 grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 border-b py-1";

export function Row({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center justify-between gap-3 border-b py-1.5 last:border-b-0">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 font-mono whitespace-nowrap tabular-nums">{children}</span>
        </div>
    );
}

// Base UI's trap only places focus when the dialog opens, and the check dialog swaps this field in later.
export const focusNode = (node: HTMLInputElement | null) => {
    node?.focus();
    node?.select();
};

/** The account balance and limit: the amount on the right, the currency it is counted in on the left. */
export function CurrencyAmountField({
    amount,
    autoFocus = false,
    codes,
    currency,
    detail,
    error,
    invalid = false,
    label,
    onAmount,
    onCurrency,
    onDraft,
}: {
    amount: number | null;
    autoFocus?: boolean;
    codes: readonly string[];
    currency: string;
    detail?: ReactNode;
    error?: ReactNode;
    invalid?: boolean;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    onCurrency?: (code: string) => void;
    onDraft?: (pending: boolean) => void;
}) {
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const { form } = useIntlayer("dashboard-transactions");
    const id = useId();
    const labelId = `${id}-label`;
    const inputId = `${id}-amount`;
    const warningId = `${id}-warning`;
    const input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const held = useRef(false);
    const shown = draft ?? (amount === null ? "" : figureText(amount, currency, numberLocale));
    const committed = useRef({ amount, currency });
    const report = (pending: boolean) => {
        if (held.current === pending) {
            return;
        }
        held.current = pending;
        onDraft?.(pending);
    };
    useOnUnmount(() => report(false));
    useSubmitGuard(input, held, () => {
        setWarned(true);
        input.current?.focus();
    });
    useOnChange([amount, currency], ([nextAmount, nextCurrency]) => {
        if (committed.current.amount === nextAmount && committed.current.currency === nextCurrency) {
            return;
        }
        committed.current = { amount: nextAmount, currency: nextCurrency };
        setDraft(null);
        setWarned(false);
        report(false);
    });
    const setInput = (node: HTMLInputElement | null) => {
        input.current = node;
        if (autoFocus) {
            focusNode(node);
        }
    };
    const options = currencyOptionsFor(codes, locale);
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const read = readCurrencyAmount(event.target.value, currency, numberLocale);
        if (read === null) {
            // The state did not change, so React would not repaint the refused key away.
            event.target.value = shown;
            return;
        }
        setDraft(read.text);
        report(!read.publish);
        if (read.publish) {
            setWarned(false);
            committed.current = { amount: read.amount, currency };
            onAmount(read.amount);
        }
    };
    const paste = (event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData("text");
        if (!carriesLabel(pasted)) {
            return;
        }
        event.preventDefault();
        const pastedAmount = readPastedAmount(pasted, currency, numberLocale);
        if (pastedAmount === null) {
            setWarned(true);
            return;
        }
        setDraft(
            pastedAmount.publish ? draftAmount(pastedAmount.amount ?? 0, currency, numberLocale) : pastedAmount.text
        );
        report(!pastedAmount.publish);
        if (pastedAmount.publish) {
            setWarned(false);
            committed.current = { amount: pastedAmount.amount, currency };
            onAmount(pastedAmount.amount);
        }
    };
    // A figure nobody changed must not reach the writer as a new amount.
    const blur = () => {
        if (held.current) {
            setWarned(true);
            return;
        }
        setDraft(null);
        setWarned(false);
    };
    const pick = (code: string) => {
        setDraft(null);
        setWarned(false);
        report(false);
        onCurrency?.(code);
    };
    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!held.current && draft === null && amount !== null) {
            setDraft(draftAmount(amount, currency, numberLocale));
        }
    };
    const warning = error ?? (warned ? form.amountRequired : null);
    return (
        <div className="flex w-full flex-col gap-1">
            <label className="text-app-label text-app-muted" htmlFor={inputId} id={labelId}>
                {label}
            </label>
            <div className="flex items-end justify-between gap-3">
                {onCurrency ? (
                    <Pick
                        align="start"
                        className="w-auto max-w-full"
                        countUnit="currency"
                        labelledBy={labelId}
                        onPick={pick}
                        options={options}
                        quiet
                        value={currency}
                    />
                ) : (
                    <span className="text-app-body text-app-muted font-mono">{currency}</span>
                )}
                <input
                    aria-describedby={warning ? warningId : undefined}
                    aria-invalid={invalid || warned || undefined}
                    autoComplete="off"
                    className="dash-figure text-app-figure focus-visible:ring-ring/30 rounded-app-sm aria-invalid:text-destructive min-w-0 flex-1 bg-transparent text-right font-semibold outline-none focus-visible:ring-3"
                    id={inputId}
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    ref={setInput}
                    spellCheck={false}
                    value={shown}
                />
            </div>
            {detail}
            {warning ? (
                <span className="text-destructive text-app-label" id={warningId} role="alert">
                    {warning}
                </span>
            ) : null}
        </div>
    );
}

export function FlowDialog({ children, head, label }: { children: ReactNode; head?: ReactNode; label: ReactNode }) {
    return (
        <>
            <Dialog.Header>
                <div className="flex items-center gap-2">
                    {head}
                    <Dialog.Title className="min-w-0 wrap-anywhere">{label}</Dialog.Title>
                </div>
            </Dialog.Header>
            {children}
        </>
    );
}

export function Fact({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center gap-2 border-b py-1.5 last:border-0">
            <span className="text-muted-foreground flex min-w-0 items-center gap-2 [&>svg]:flex-none">{label}</span>
            <span className="dash-figure ms-auto shrink-0 whitespace-nowrap">{children}</span>
        </div>
    );
}
