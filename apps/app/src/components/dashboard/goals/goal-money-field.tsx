import { useOnChange, useOnMount, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";

import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";

/** A goal amount: the label above an input group with the fixed currency as its leading addon. */
export function GoalMoneyField({
    amount,
    autoFocus = false,
    currency,
    disabled = false,
    error,
    invalid = false,
    label,
    onAmount,
    onDraft,
    requiredMessage,
}: {
    amount: number | null;
    autoFocus?: boolean;
    currency: string;
    disabled?: boolean;
    error?: ReactNode;
    invalid?: boolean;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    onDraft?: (pending: boolean) => void;
    requiredMessage?: ReactNode;
}) {
    const numberLocale = useNumberLocale();
    const id = useId();
    const inputId = `${id}-amount`;
    const errorId = `${id}-error`;
    const input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const held = useRef(false);
    const displayed = (value: number | null) => (value === null ? "" : figureText(value, currency, numberLocale));
    const shown = draft ?? displayed(amount);
    const committed = useRef({ amount, currency });
    const report = (pending: boolean) => {
        if (held.current === pending) {
            return;
        }
        held.current = pending;
        onDraft?.(pending);
    };
    useOnMount(() => {
        if (autoFocus) {
            input.current?.focus();
            input.current?.select();
        }
    });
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
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const text = event.target.value;
        if (/[-\u2212]/.test(text)) {
            event.target.value = shown;
            return;
        }
        const read = readCurrencyAmount(text, currency, numberLocale);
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
        if (/[-\u2212]/.test(pasted)) {
            setWarned(true);
            return;
        }
        const pastedAmount = readPastedAmount(pasted, currency, numberLocale);
        if (pastedAmount === null) {
            setWarned(true);
            return;
        }
        const text = pastedAmount.publish
            ? draftAmount(pastedAmount.amount ?? 0, currency, numberLocale)
            : pastedAmount.text;
        setDraft(text);
        report(!pastedAmount.publish);
        if (pastedAmount.publish) {
            setWarned(false);
            committed.current = { amount: pastedAmount.amount, currency };
            onAmount(pastedAmount.amount);
        }
    };
    const blur = () => {
        if (held.current) {
            setWarned(true);
            return;
        }
        setDraft(null);
        setWarned(false);
    };
    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!held.current && draft === null && amount !== null) {
            setDraft(draftAmount(amount, currency, numberLocale));
        }
    };
    const warning = error ?? (warned ? requiredMessage : null);
    const bad = invalid || warned;
    return (
        <Field className="gap-1.5" data-invalid={bad ? true : undefined}>
            <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
            <InputGroup className="h-9.5">
                <InputGroupAddon
                    align="inline-start"
                    className="border-app-rule rounded-l-app-sm h-full cursor-default gap-0 border-r py-0 pr-2.5 pl-2.5"
                >
                    <InputGroupText className="text-app-label text-app-muted font-medium">{currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                    aria-describedby={warning ? errorId : undefined}
                    aria-invalid={bad || undefined}
                    autoComplete="off"
                    className="dash-figure text-app-body text-right font-mono tabular-nums"
                    disabled={disabled}
                    id={inputId}
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    ref={input}
                    spellCheck={false}
                    value={shown}
                />
            </InputGroup>
            {warning ? <FieldError id={errorId}>{warning}</FieldError> : null}
        </Field>
    );
}
