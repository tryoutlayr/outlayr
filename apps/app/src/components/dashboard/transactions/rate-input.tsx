import { useOnChange, useOnMount, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useIntlayer } from "react-intlayer";

import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Input } from "@/components/ui/input";
import { useNumberLocale } from "@/lib/exchange-locale";
import { RATE_DECIMALS, rateDraft as draftRate, rateFigure } from "@/lib/exchange-quote";
import { readTyped } from "@/lib/typed-amount";

/**
 * The same-currency custom per-USD rate: read at six places in the number locale, and held while half a figure is
 * typed so the form and the drawer's autosave both wait for it.
 */
export function PerUsdRateInput({
    invalid,
    onDraft,
    onText,
    text,
}: {
    invalid: boolean;
    onDraft?: (pending: boolean) => void;
    onText: (text: string) => void;
    text: string;
}) {
    const { form } = useIntlayer("dashboard-transactions");
    const locale = useNumberLocale();
    const warnId = useId();
    const input = useRef<HTMLInputElement>(null);
    const held = useRef(false);
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const committed = useRef(text);
    const pendingOf = (next: string) => {
        const read = readTyped(next, RATE_DECIMALS, locale);
        return read === null || !read.publish;
    };
    const settledText = (next: string) => {
        const read = readTyped(next, RATE_DECIMALS, locale);
        return read !== null && read.publish && read.amount !== null ? rateFigure(read.amount, locale) : next;
    };
    const report = (pending: boolean) => {
        held.current = pending;
        onDraft?.(pending);
    };
    const shown = draft ?? settledText(text);
    useOnMount(() => {
        report(pendingOf(text));
    });
    useOnUnmount(() => report(false));
    useSubmitGuard(input, held, () => {
        setWarned(true);
        input.current?.focus();
    });
    useOnChange([text], ([next]) => {
        if (committed.current === next) {
            return;
        }
        committed.current = next;
        setDraft(null);
        setWarned(false);
        report(pendingOf(next));
    });
    const change = (event: ChangeEvent<HTMLInputElement>) => {
        const next = event.target.value;
        const read = readTyped(next, RATE_DECIMALS, locale);
        if (read === null) {
            // The state did not change, so React would not repaint the refused key away.
            event.target.value = shown;
            return;
        }
        setDraft(next);
        setWarned(false);
        report(!read.publish);
        if (read.publish) {
            const emitted = read.amount === null ? "" : draftRate(read.amount, locale);
            committed.current = emitted;
            onText(emitted);
        }
    };
    const blur = () => {
        if (held.current) {
            setWarned(true);
            return;
        }
        setDraft(null);
    };
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <Input
                aria-describedby={invalid || warned ? warnId : undefined}
                aria-invalid={invalid || warned || undefined}
                aria-label={form.ratePerUsd.value}
                className="w-24 font-mono tabular-nums"
                inputMode="decimal"
                look="panel"
                onBlur={blur}
                onChange={change}
                onFocus={() => {
                    if (held.current) {
                        return;
                    }
                    const read = readTyped(text, RATE_DECIMALS, locale);
                    setDraft(
                        read !== null && read.publish && read.amount !== null ? draftRate(read.amount, locale) : text
                    );
                }}
                ref={input}
                spellCheck={false}
                value={shown}
            />
            {invalid || warned ? (
                <span className="text-destructive text-app-label text-right" id={warnId} role="alert">
                    {form.rateRequired}
                </span>
            ) : null}
        </div>
    );
}
