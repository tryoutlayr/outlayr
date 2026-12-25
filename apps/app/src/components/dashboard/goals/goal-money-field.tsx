import { useId, useRef } from "react";
import type { ReactNode } from "react";

import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { useMoneyField } from "@/components/ui/use-money-field";

/** A goal amount: the label above an input group with the fixed currency as its leading addon. */
export function GoalMoneyField({
    amount,
    currency,
    error,
    invalid = false,
    label,
    onAmount,
    onDraft,
    requiredMessage,
}: {
    amount: number | null;
    currency: string;
    error?: ReactNode;
    invalid?: boolean;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    onDraft?: (pending: boolean) => void;
    requiredMessage?: ReactNode;
}) {
    const id = useId();
    const inputId = `${id}-amount`;
    const errorId = `${id}-error`;
    const input = useRef<HTMLInputElement>(null);
    const { blur, focus, paste, shown, typed, warned } = useMoneyField({
        amount,
        currency,
        input,
        onAmount,
        onDraft,
    });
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
