import { useOnChange, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";
import { cn } from "@/lib/utils";

export function MoneyGroup({
    amount,
    autoFocus = false,
    codes,
    currency,
    error,
    invalid = false,
    label,
    onAmount,
    onBlur,
    onCurrency,
    onDraft,
    signed = false,
}: {
    amount: number | null;
    autoFocus?: boolean;
    codes: readonly string[];
    currency: string;
    error?: ReactNode;
    invalid?: boolean;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    onBlur?: () => void;
    onCurrency?: (code: string) => void;
    onDraft?: (pending: boolean) => void;
    signed?: boolean;
}) {
    const { flows } = useIntlayer("dashboard-accounts");
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const id = useId();
    const inputId = `${id}-amount`;
    const labelId = `${id}-label`;
    const input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const held = useRef(false);
    const displayed = (value: number | null) => {
        if (value === null) {
            return "";
        }
        const minus = signed && value < 0;
        return `${minus ? "-" : ""}${figureText(Math.abs(value), currency, numberLocale)}`;
    };
    const shown = draft ?? displayed(amount);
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
    const readInput = (text: string) => {
        const trimmed = text.trimStart();
        const minus = signed && trimmed.startsWith("-");
        const body = minus ? trimmed.slice(1) : text;
        if (!signed && /[-\u2212]/.test(text)) {
            return null;
        }
        const read = readCurrencyAmount(body, currency, numberLocale);
        return read === null ? null : { minus, read };
    };
    const publish = (value: number | null, minus: boolean) => {
        let next = value;
        if (value !== null && minus && value !== 0) {
            next = -value;
        }
        committed.current = { amount: next, currency };
        onAmount(next);
    };
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const parsed = readInput(event.target.value);
        if (parsed === null) {
            // The state did not change, so React would not repaint the refused key away.
            event.target.value = shown;
            return;
        }
        const { minus, read } = parsed;
        const incompleteSign = minus && read.amount === null;
        setDraft(minus ? `-${read.text}` : read.text);
        report(!read.publish || incompleteSign);
        if (read.publish && !incompleteSign) {
            setWarned(false);
            publish(read.amount, minus);
        }
    };
    const paste = (event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData("text");
        if (!carriesLabel(pasted)) {
            return;
        }
        event.preventDefault();
        const trimmed = pasted.trimStart();
        const minus = signed && trimmed.startsWith("-");
        const body = minus ? trimmed.slice(1) : pasted;
        if (!signed && /[-\u2212]/.test(pasted)) {
            setWarned(true);
            return;
        }
        const pastedAmount = readPastedAmount(body, currency, numberLocale);
        if (pastedAmount === null) {
            setWarned(true);
            return;
        }
        const incompleteSign = minus && pastedAmount.amount === null;
        const text = pastedAmount.publish
            ? draftAmount(pastedAmount.amount ?? 0, currency, numberLocale)
            : pastedAmount.text;
        setDraft(minus ? `-${text}` : text);
        report(!pastedAmount.publish || incompleteSign);
        if (pastedAmount.publish && !incompleteSign) {
            setWarned(false);
            publish(pastedAmount.amount, minus);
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
            const minus = signed && amount < 0;
            setDraft(`${minus ? "-" : ""}${draftAmount(Math.abs(amount), currency, numberLocale)}`);
        }
    };
    const warning = error ?? (warned ? flows.amountRequired : null);
    const bad = invalid || warned;
    const options = currencyOptionsFor(codes, locale);
    const setInput = (node: HTMLInputElement | null) => {
        input.current = node;
        if (autoFocus) {
            node?.focus();
        }
    };
    return (
        <Field className="gap-1.5" data-invalid={bad ? true : undefined} onBlur={onBlur}>
            <FieldLabel htmlFor={inputId} id={labelId}>
                {label}
            </FieldLabel>
            <InputGroup className={cn(bad && "has-[[data-slot][aria-invalid=true]]:ring-3")}>
                <InputGroupAddon
                    align="inline-start"
                    className={onCurrency ? "cursor-default gap-0 pr-0 pl-1.5" : "gap-0 pr-0 pl-2.5"}
                >
                    {onCurrency ? (
                        <Select
                            items={options.map((option) => ({ label: option.label, value: option.value }))}
                            onValueChange={(next) => {
                                if (next !== null) {
                                    onCurrency(next);
                                }
                            }}
                            value={currency}
                        >
                            <SelectTrigger
                                aria-label={currency}
                                size="sm"
                                className="text-muted-foreground text-app-label h-7 w-auto gap-1 border-0 bg-transparent px-1.5 font-mono shadow-none focus-visible:ring-2"
                            >
                                <SelectValue>{currency}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {options.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    ) : (
                        <InputGroupText className="text-muted-foreground text-app-label font-mono">
                            {currency}
                        </InputGroupText>
                    )}
                </InputGroupAddon>
                <InputGroupInput
                    aria-describedby={warning ? `${id}-error` : undefined}
                    aria-invalid={bad || undefined}
                    autoComplete="off"
                    id={inputId}
                    className="font-mono tabular-nums"
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    ref={setInput}
                    spellCheck={false}
                    value={shown}
                />
            </InputGroup>
            {warning ? <FieldError id={`${id}-error`}>{warning}</FieldError> : null}
        </Field>
    );
}
