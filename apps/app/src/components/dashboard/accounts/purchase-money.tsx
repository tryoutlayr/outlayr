import { useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { useId, useRef } from "react";
import type { ReactNode } from "react";

import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { useMoneyField } from "@/components/ui/use-money-field";
import { figureText } from "@/lib/exchange-quote";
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
    const timers = useTimers();
    const id = useId();
    const inputId = `${id}-amount`;
    const errorId = `${id}-error`;
    const input = useRef<HTMLInputElement>(null);
    useOnMount(() => {
        if (autoFocus) {
            input.current?.focus();
        }
    });
    const { blur, focus, numberLocale, paste, shown, typed, warned } = useMoneyField({
        amount,
        currency,
        input,
        onAmount,
        onDraft,
        onBlur,
        reselect: () => {
            timers.frame(() => {
                if (document.activeElement === input.current) {
                    input.current?.select();
                }
            });
        },
    });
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
