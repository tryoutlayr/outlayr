import { useOnChange, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, RefObject } from "react";

import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";

import { useSubmitGuard } from "./amount-draft";

interface MoneyFieldOptions {
    amount: number | null;
    currency: string;
    input: RefObject<HTMLInputElement | null>;
    onAmount: (amount: number | null) => void;
    onBlur?: () => void;
    onDraft?: (pending: boolean) => void;
    onTouch?: () => void;
    keepPending?: boolean;
    positiveOnlyOnFocus?: boolean;
    replaceKey?: number;
    reselect?: () => void;
}

export function useMoneyField({
    amount,
    currency,
    input,
    keepPending = false,
    onAmount,
    onBlur,
    onDraft,
    onTouch,
    positiveOnlyOnFocus = false,
    replaceKey = 0,
    reselect,
}: MoneyFieldOptions) {
    const numberLocale = useNumberLocale();
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const held = useRef(false);
    const committed = useRef({ amount, currency });
    const replace = useRef(replaceKey);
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
    useOnChange([amount, currency, replaceKey], ([nextAmount, nextCurrency, nextKey]) => {
        const replaced = replace.current !== nextKey;
        replace.current = nextKey;
        const last = committed.current;
        if (!replaced && last.amount === nextAmount && last.currency === nextCurrency) {
            return;
        }
        const currencyChanged = last.currency !== nextCurrency;
        committed.current = { amount: nextAmount, currency: nextCurrency };
        if (keepPending && !replaced && !currencyChanged && held.current) {
            return;
        }
        setDraft(null);
        setWarned(false);
        report(false);
    });
    const shown = draft ?? (amount === null ? "" : figureText(amount, currency, numberLocale));
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const text = event.target.value;
        if (/[-\u2212]/.test(text)) {
            event.target.value = shown;
            return;
        }
        const read = readCurrencyAmount(text, currency, numberLocale);
        if (read === null) {
            // React will not repaint a refused key when the state stays the same.
            event.target.value = shown;
            return;
        }
        onTouch?.();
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
        onTouch?.();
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
        if (!held.current && draft === null && amount !== null && (!positiveOnlyOnFocus || amount > 0)) {
            setDraft(draftAmount(amount, currency, numberLocale));
            reselect?.();
        }
    };
    return { blur, focus, numberLocale, paste, shown, typed, warned };
}
