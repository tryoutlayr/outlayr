import { LockKeyholeIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnChange, useOnMount, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";
import { cn } from "@/lib/utils";

/** A schedule amount: currency addon on an InputGroup, right-aligned decimal draft, invalid state. */
export function MoneyInput({
    amount,
    currency,
    error,
    initialDraft,
    invalid = false,
    label,
    onDraft,
    onDraftText,
    onRefused,
    onValueChange,
    replaceKey = 0,
}: {
    amount: number | null;
    currency: string;
    error?: ReactNode;
    initialDraft?: string | null;
    invalid?: boolean;
    label: ReactNode;
    onDraft?: (pending: boolean) => void;
    onDraftText?: (text: string | null) => void;
    onRefused?: () => void;
    onValueChange: (amount: number | null) => void;
    replaceKey?: number;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const numberLocale = useNumberLocale();
    const id = useId();
    const inputId = `${id}-amount`;
    const errorId = `${id}-error`;
    const input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState<string | null>(initialDraft ?? null);
    const [warned, setWarned] = useState(false);
    const committed = useRef({ amount, currency });
    const replace = useRef(replaceKey);
    const restoredPending =
        initialDraft !== null &&
        initialDraft !== undefined &&
        readCurrencyAmount(initialDraft, currency, numberLocale)?.publish === false;
    const held = useRef(restoredPending);
    const shown = draft ?? (amount === null ? "" : figureText(amount, currency, numberLocale));
    const report = (pending: boolean) => {
        if (held.current === pending) {
            return;
        }
        held.current = pending;
        onDraft?.(pending);
    };
    useOnMount(() => {
        if (restoredPending) {
            setWarned(true);
            onDraft?.(true);
        }
    });
    useOnUnmount(() => report(false));
    useSubmitGuard(input, held, () => {
        setWarned(true);
        input.current?.focus();
        onRefused?.();
    });
    useOnChange([amount, currency, replaceKey], ([nextAmount, nextCurrency, nextKey]) => {
        const replaced = replace.current !== nextKey;
        replace.current = nextKey;
        const last = committed.current;
        if (!replaced && last.amount === nextAmount && last.currency === nextCurrency) {
            return;
        }
        const currencyChanged = last.currency !== nextCurrency;
        committed.current = { amount: nextAmount, currency: nextCurrency };
        if (!replaced && !currencyChanged && held.current) {
            return;
        }
        setDraft(null);
        onDraftText?.(null);
        setWarned(false);
        report(false);
    });
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const read = readCurrencyAmount(event.target.value, currency, numberLocale);
        if (read === null) {
            // The state did not change, so React would not repaint the refused key away.
            event.target.value = shown;
            return;
        }
        setDraft(read.text);
        onDraftText?.(read.text);
        report(!read.publish);
        if (read.publish) {
            setWarned(false);
            committed.current = { amount: read.amount, currency };
            onValueChange(read.amount);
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
        const text = pastedAmount.publish
            ? draftAmount(pastedAmount.amount ?? 0, currency, numberLocale)
            : pastedAmount.text;
        setDraft(text);
        onDraftText?.(text);
        report(!pastedAmount.publish);
        if (pastedAmount.publish) {
            setWarned(false);
            committed.current = { amount: pastedAmount.amount, currency };
            onValueChange(pastedAmount.amount);
        }
    };
    const blur = () => {
        if (held.current) {
            setWarned(true);
            return;
        }
        setDraft(null);
        onDraftText?.(null);
        setWarned(false);
    };
    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!held.current && draft === null && amount !== null) {
            const text = draftAmount(amount, currency, numberLocale);
            setDraft(text);
            onDraftText?.(text);
        }
    };
    const warning = error ?? (warned ? copy.form.errors.amountRequired : null);
    const bad = invalid || warned;
    return (
        <Field className="gap-1.5" data-invalid={bad ? true : undefined}>
            <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
            <InputGroup className={cn(bad && "has-[[data-slot][aria-invalid=true]]:ring-3")}>
                <InputGroupAddon
                    align="inline-start"
                    className="border-app-rule h-full cursor-default gap-1.5 border-r py-0 pr-2.5 pl-2.5"
                >
                    <InputGroupText className="text-app-label text-app-muted font-medium">{currency}</InputGroupText>
                    <HugeiconsIcon
                        aria-hidden
                        className="text-app-muted size-3.5"
                        icon={LockKeyholeIcon}
                        strokeWidth={1.8}
                    />
                </InputGroupAddon>
                <InputGroupInput
                    aria-describedby={warning ? errorId : undefined}
                    aria-invalid={bad || undefined}
                    autoComplete="off"
                    className="dash-figure text-app-body text-end font-mono tabular-nums"
                    id={inputId}
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    placeholder=""
                    ref={input}
                    spellCheck={false}
                    value={shown}
                />
            </InputGroup>
            {warning ? <FieldError id={errorId}>{warning}</FieldError> : null}
        </Field>
    );
}
