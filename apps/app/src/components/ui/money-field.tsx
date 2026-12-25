import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange, useOnUnmount } from "@outlayr/shared/lifecycle";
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
import { cn } from "@/lib/utils";

export interface MoneyFieldValue {
    amount: number | null;
    code: string;
}

interface MoneyFieldProps {
    className?: string;
    codes: readonly string[];
    label: ReactNode;
    onDraft: (pending: boolean) => void;
    onDraftText: (text: string | null) => void;
    onValueChange: (value: MoneyFieldValue) => void;
    value: MoneyFieldValue;
}

function CurrencyControl({
    code,
    codes,
    labelId,
    onPick,
    options,
}: {
    code: string;
    codes: readonly string[];
    labelId: string;
    onPick: (value: string) => void;
    options: ReturnType<typeof currencyOptionsFor>;
}) {
    if (codes.length > 1) {
        return (
            <Pick
                align="end"
                className="text-app-ink bg-app-fill data-popup-open:bg-app-fill data-popup-open:text-app-ink hover:bg-app-fill text-app-body ms-0 me-0 h-9 min-w-0 shrink-0 gap-1.5 rounded-full border-0 px-3 py-0 font-semibold shadow-none"
                countUnit="currency"
                fallbackLabel={code}
                labelledBy={labelId}
                onPick={onPick}
                options={options}
                quiet
                value={code}
            />
        );
    }
    return (
        <span className="bg-app-fill text-app-ink text-app-body inline-flex h-9 shrink-0 items-center rounded-full px-3 py-0 font-mono font-semibold">
            {code}
        </span>
    );
}

export function MoneyField({ className, codes, label, onDraft, onDraftText, onValueChange, value }: MoneyFieldProps) {
    const { form } = useIntlayer("dashboard-transactions");
    const locale = useNumberLocale();
    const { locale: uiLocale } = useLocale();
    const id = useId();
    const inputId = `${id}-amount`;
    const labelId = `${id}-label`;
    const warnId = `${id}-warning`;
    const input = useRef<HTMLInputElement>(null);
    const [warned, setWarned] = useState(false);
    const [draft, setDraft] = useState<string | null>(null);
    const { amount, code } = value;
    const shown = draft ?? (amount === null ? "" : figureText(amount, code, locale));
    const committed = useRef<MoneyFieldValue>({ amount, code });
    const held = useRef(false);
    const report = (pending: boolean) => {
        if (held.current === pending) {
            return;
        }
        held.current = pending;
        onDraft(pending);
    };
    useOnUnmount(() => report(false));
    useSubmitGuard(input, held, () => {
        setWarned(true);
        input.current?.focus();
    });
    useOnChange([amount, code], ([nextAmount, nextCode]) => {
        const last = committed.current;
        if (last.amount === nextAmount && last.code === nextCode) {
            return;
        }
        const currencyChanged = last.code !== nextCode;
        committed.current = { amount: nextAmount, code: nextCode };
        // An amount change can leave an unfinished draft in place. A new currency replaces it.
        if (!currencyChanged && held.current) {
            return;
        }
        setDraft(null);
        onDraftText(null);
        setWarned(false);
        report(false);
    });
    if (code === "") {
        return null;
    }
    const options = currencyOptionsFor(codes, uiLocale);
    const commit = (next: MoneyFieldValue) => {
        committed.current = next;
        onValueChange(next);
    };
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const read = readCurrencyAmount(event.target.value, code, locale);
        if (read === null) {
            // The state did not change, so React would not repaint the refused key away.
            event.target.value = shown;
            return;
        }
        setDraft(read.text);
        onDraftText(read.text);
        report(!read.publish);
        if (read.publish) {
            setWarned(false);
            commit({ amount: read.amount, code });
        }
    };
    const blur = () => {
        if (held.current) {
            setWarned(true);
            return;
        }
        setDraft(null);
        onDraftText(null);
        setWarned(false);
    };
    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!held.current && draft === null && amount !== null) {
            const text = draftAmount(amount, code, locale);
            setDraft(text);
            onDraftText(text);
        }
    };
    const paste = (event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData("text");
        if (!carriesLabel(pasted)) {
            return;
        }
        event.preventDefault();
        const pastedAmount = readPastedAmount(pasted, code, locale);
        if (pastedAmount === null) {
            setWarned(true);
            return;
        }
        const text = pastedAmount.publish ? draftAmount(pastedAmount.amount ?? 0, code, locale) : pastedAmount.text;
        setDraft(text);
        onDraftText(text);
        report(!pastedAmount.publish);
        if (pastedAmount.publish) {
            setWarned(false);
            commit({ amount: pastedAmount.amount, code });
        }
    };
    const pick = (next: string) => {
        setDraft(null);
        onDraftText(null);
        setWarned(false);
        report(false);
        commit({ amount: amount === null ? null : roundMoney(amount, decimalsFor(next)), code: next });
    };
    return (
        <div
            className={cn(
                "rounded-app-2xl bg-app-group has-[input:focus-visible]:border-app-tint has-[input:focus-visible]:ring-app-tint/22 flex w-full flex-col gap-1.5 border border-transparent px-5 pt-3.5 pb-4 has-[input:focus-visible]:ring-3",
                className
            )}
        >
            <label className="text-app-body text-app-muted" htmlFor={inputId} id={labelId}>
                {label}
            </label>
            <div className="flex items-center gap-3">
                <input
                    aria-describedby={warned ? warnId : undefined}
                    aria-invalid={warned || undefined}
                    autoComplete="off"
                    className="dash-figure rounded-app-sm aria-invalid:text-app-warn text-app-display min-w-0 flex-1 bg-transparent text-start font-medium tracking-tight outline-none"
                    data-slot="money-input"
                    id={inputId}
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    placeholder="0"
                    ref={input}
                    spellCheck={false}
                    value={shown}
                />
                <CurrencyControl code={code} codes={codes} labelId={labelId} onPick={pick} options={options} />
            </div>
            {warned ? (
                <span className="text-app-warn text-app-label" id={warnId} role="alert">
                    {form.amountRequired}
                </span>
            ) : null}
        </div>
    );
}
