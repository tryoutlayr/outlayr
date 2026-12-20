import { useOnChange, useOnMount, useOnUnmount, useTimers } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";

import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";
import { cn } from "@/lib/utils";

export function PurchaseAmountField({
    amount,
    autoFocus = false,
    currency,
    error,
    hero = false,
    invalid = false,
    label,
    onAmount,
    onBlur,
    onDraft,
    requiredMessage,
}: {
    amount: number | null;
    autoFocus?: boolean;
    currency: string;
    error?: ReactNode;
    hero?: boolean;
    invalid?: boolean;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    onBlur?: () => void;
    onDraft?: (pending: boolean) => void;
    requiredMessage: ReactNode;
}) {
    const numberLocale = useNumberLocale();
    const timers = useTimers();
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
        onBlur?.();
    };
    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!held.current && draft === null && amount !== null) {
            setDraft(draftAmount(amount, currency, numberLocale));
            timers.frame(() => {
                if (document.activeElement === input.current) {
                    input.current?.select();
                }
            });
        }
    };
    const warning = error ?? (warned ? requiredMessage : null);
    const bad = invalid || warned;
    let groupClass: string | undefined;
    if (hero && bad) {
        groupClass =
            "has-[[data-slot=input-group-control]:focus-visible]:border-app-warn rounded-app-sm border-app-warn bg-app-input ring-app-warn/20 has-[[data-slot=input-group-control]:focus-visible]:ring-app-warn/20 h-16 border px-2 shadow-none ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-3";
    } else if (hero) {
        groupClass =
            "has-[[data-slot=input-group-control]:focus-visible]:border-app-tint border-app-rule h-16 rounded-none border-0 border-b bg-transparent px-0 pb-2 shadow-none has-[[data-slot=input-group-control]:focus-visible]:ring-0";
    }
    return (
        <Field className={cn("min-w-0", hero ? "gap-1" : "gap-1.5")} data-invalid={bad || undefined}>
            <FieldLabel className={hero ? "sr-only" : "text-app-label"} htmlFor={inputId}>
                {label}
            </FieldLabel>
            <InputGroup className={groupClass}>
                <InputGroupAddon
                    align="inline-start"
                    className={cn("cursor-default py-0 pr-0", hero ? "pl-0" : "pl-3")}
                >
                    <InputGroupText className="text-app-label text-app-muted font-mono">{currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                    aria-describedby={warning ? errorId : undefined}
                    aria-invalid={bad || undefined}
                    autoComplete="off"
                    className={cn(
                        "dash-figure placeholder:text-muted-foreground text-right font-medium tabular-nums placeholder:font-normal",
                        hero
                            ? "h-auto px-2 text-[length:var(--text-app-statement-sm)] leading-none tracking-[-0.06em] max-sm:text-[length:38px]"
                            : "text-app-body px-3"
                    )}
                    id={inputId}
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    placeholder={figureText(0, currency, numberLocale)}
                    ref={input}
                    spellCheck={false}
                    value={shown}
                />
            </InputGroup>
            {warning ? <FieldError id={errorId}>{warning}</FieldError> : null}
        </Field>
    );
}
