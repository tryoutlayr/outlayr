import { PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { isUsdValued } from "@outlayr/money/currency";
import { useOnMount, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { DateTimeField } from "@/components/ui/date-time-field";
import { MoneyField } from "@/components/ui/money-field";
import type { MoneyFieldValue } from "@/components/ui/money-field";
import type { BulkChange, EditRefusal } from "@/lib/bulk-writes";
import { draftAmount, readCurrencyAmount } from "@/lib/currency-amount";
import { baseOf, previewUsd, valuesOf, wallText } from "@/lib/entry-writes";
import type { Doc } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { RATE_DECIMALS } from "@/lib/exchange-quote";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { currencyPerUsd } from "@/lib/transfer-create";
import { readTyped } from "@/lib/typed-amount";

import { useRefusalText } from "./entry-pane-commit";
import type { EntryCommit } from "./entry-pane-commit";
import { PerUsdRateInput } from "./rate-input";

const ACTIONS = "flex items-center justify-end gap-2";

function readDraftAmount(text: string | null, value: MoneyFieldValue, locale: string) {
    if (text === null) {
        return value.amount;
    }
    const read = readCurrencyAmount(text, value.code, locale);
    return read?.publish ? read.amount : null;
}

export function AmountForm({
    cancelledRef,
    commit,
    doc,
    onClose,
}: {
    cancelledRef: RefObject<boolean>;
    commit: EntryCommit;
    doc: Doc;
    onClose: () => void;
}) {
    const { ledger, overview } = useDashboard();
    const { detail, form, record } = useIntlayer("dashboard-transactions");
    const { inline } = useIntlayer("dashboard-ledger");
    const { money } = useDisplayFormat();
    const locale = useNumberLocale();
    const refusalText = useRefusalText();
    const box = useRef<HTMLDivElement>(null);
    const initialCode = doc.currency ?? ledger.currency;
    const [value, setValue] = useState<MoneyFieldValue>({ amount: doc.amount, code: initialCode });
    const [text, setText] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [problem, setProblem] = useState<EditRefusal | null>(null);
    const [rateText, setRateText] = useState("");
    const [ratePending, setRatePending] = useState(false);
    const settled = useRef(false);
    const dateText = wallText(doc.date, ledger);
    const inUse = [...new Set([ledger.currency, ...overview.balances.accounts.map((row) => row.currency)])];
    const codes = [...inUse, ...PICKABLE_CURRENCY_CODES.filter((code) => !inUse.includes(code))];
    const readAmount = readDraftAmount(text, value, locale);
    const base = baseOf(ledger, doc, locale);
    const baseRateType = value.code === initialCode ? base.start.rateType : "official";
    const foreign = value.code !== ledger.currency && !isUsdValued(value.code);
    const officialRate = foreign
        ? currencyPerUsd(ledger, value.code, dateText, baseRateType === "eur_reference" ? "eur_reference" : "official")
        : null;
    const needsOwnRate = foreign && baseRateType !== "custom" && officialRate === null;
    const customRead = readTyped(rateText, RATE_DECIMALS, locale);
    const customAmount = customRead !== null && customRead.publish ? customRead.amount : null;
    const useOwnRate = needsOwnRate && customAmount !== null && customAmount > 0;
    const sourceRate = useOwnRate ? "custom" : baseRateType;
    const startValues = valuesOf(ledger, doc, locale);
    let previewRateText = "";
    if (useOwnRate) {
        previewRateText = rateText;
    } else if (baseRateType === "custom") {
        previewRateText = startValues.rateText;
    }
    const previewValues = {
        ...startValues,
        amountText: readAmount === null ? "" : draftAmount(readAmount, value.code, locale),
        currency: value.code,
        rateText: previewRateText,
        rateType: useOwnRate ? "custom" : baseRateType,
    };
    const converted =
        readAmount === null || pending || value.code === ledger.currency
            ? null
            : previewUsd(ledger, previewValues, base, locale);
    let perUsd: number | null = null;
    if (foreign) {
        if (sourceRate === "custom") {
            perUsd = useOwnRate ? customAmount : doc.exchangeRate;
        } else {
            perUsd = officialRate;
        }
    }
    let rateName: string = form.rateOfficial.value;
    if (sourceRate === "custom") {
        rateName = form.rateCustom.value;
    } else if (sourceRate === "eur_reference") {
        rateName = "EUR (BCV)";
    }
    useOnMount(() => {
        // StrictMode's throwaway unmount runs the autosave, which settles an unchanged draft.
        settled.current = false;
        box.current?.querySelector<HTMLInputElement>('[data-slot="money-input"]')?.focus();
    });
    const save = (silent: boolean) => {
        if (settled.current || cancelledRef.current) {
            return false;
        }
        const amount = readDraftAmount(text, value, locale);
        if (amount === null || !(amount > 0)) {
            if (!silent) {
                setProblem("amount");
            }
            return false;
        }
        if (ratePending) {
            if (!silent) {
                setProblem("rate");
            }
            return false;
        }
        if (amount === doc.amount && value.code === initialCode) {
            settled.current = true;
            if (!silent) {
                onClose();
            }
            return true;
        }
        const change: BulkChange = () =>
            value.code === initialCode
                ? {
                      amountText: draftAmount(amount, value.code, locale),
                      currency: value.code,
                      currencyByHand: true,
                  }
                : {
                      amountText: draftAmount(amount, value.code, locale),
                      currency: value.code,
                      currencyByHand: true,
                      ...(useOwnRate ? { rateText, rateType: "custom" as const } : { rateType: "official" as const }),
                  };
        const refusal = commit(change, inline.amountSaved.value);
        if (refusal !== null) {
            if (!silent) {
                setProblem(refusal);
            }
            return false;
        }
        settled.current = true;
        if (!silent) {
            onClose();
        }
        return true;
    };
    useOnUnmount(() => {
        if (!settled.current && !cancelledRef.current) {
            save(true);
        }
    });
    const detailLine =
        converted === null ? null : (
            <div className="border-border text-app-label flex h-10 items-center justify-between gap-3 border-b">
                <span className="text-muted-foreground min-w-0 truncate">
                    {rateName}
                    {perUsd === null
                        ? ""
                        : ` · ${detail.perUnit({ rate: money(perUsd, value.code), currency: "USD" }).value}`}
                </span>
                <span className="shrink-0 font-mono tabular-nums">{money(converted, ledger.currency)}</span>
            </div>
        );
    const ownRateLine = (
        <div className="border-border text-app-label flex min-h-10 items-center justify-between gap-3 border-b py-1.5">
            <span className="text-muted-foreground min-w-0 truncate">
                {form.rateCustom}
                {converted === null || perUsd === null
                    ? ""
                    : ` · ${detail.perUnit({ rate: money(perUsd, value.code), currency: "USD" }).value}`}
            </span>
            <PerUsdRateInput
                invalid={problem === "rate"}
                onDraft={setRatePending}
                onText={(next) => {
                    setRateText(next);
                    setProblem(null);
                }}
                text={rateText}
            />
        </div>
    );
    return (
        <div className="flex flex-col gap-3.5" ref={box}>
            <MoneyField
                className="max-w-none"
                codes={codes}
                label={form.amount.value}
                onDraft={(next) => setPending(next)}
                onDraftText={(next) => {
                    setText(next);
                    setProblem(null);
                }}
                onValueChange={(next) => {
                    if (next.code !== value.code) {
                        setRateText("");
                        setRatePending(false);
                    }
                    setValue(next);
                    if (next.code !== value.code) {
                        setText(null);
                    }
                    setProblem(null);
                }}
                value={value}
            />
            {needsOwnRate ? ownRateLine : detailLine}
            {problem === null ? null : (
                <p className="text-app-warn text-app-label" role="alert">
                    {refusalText(problem)}
                </p>
            )}
            <div className={ACTIONS}>
                <Button
                    look="panel"
                    onClick={() => {
                        cancelledRef.current = true;
                        onClose();
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {record.cancel}
                </Button>
                <Button
                    look="panel"
                    onClick={() => {
                        save(false);
                    }}
                    size="sm"
                    type="button"
                >
                    {record.save}
                </Button>
            </div>
        </div>
    );
}

export function DateForm({
    cancelledRef,
    commit,
    doc,
    onClose,
}: {
    cancelledRef: RefObject<boolean>;
    commit: EntryCommit;
    doc: Doc;
    onClose: () => void;
}) {
    const { ledger } = useDashboard();
    const { record } = useIntlayer("dashboard-transactions");
    const { inline } = useIntlayer("dashboard-ledger");
    const refusalText = useRefusalText();
    const box = useRef<HTMLDivElement>(null);
    const initial = wallText(doc.date, ledger);
    const [dateText, setDateText] = useState(initial);
    const [dayInvalid, setDayInvalid] = useState(false);
    const [timeInvalid, setTimeInvalid] = useState(false);
    const [problem, setProblem] = useState<EditRefusal | null>(null);
    const settled = useRef(false);
    useOnMount(() => {
        // StrictMode's throwaway unmount runs the autosave, which settles an unchanged draft.
        settled.current = false;
        box.current?.querySelector<HTMLElement>("button, input")?.focus();
    });
    const save = (silent: boolean) => {
        if (settled.current || cancelledRef.current) {
            return false;
        }
        if (dayInvalid || timeInvalid) {
            return false;
        }
        if (dateText === initial) {
            settled.current = true;
            if (!silent) {
                onClose();
            }
            return true;
        }
        const refusal = commit(() => ({ dateText }), inline.dateSaved.value);
        if (refusal !== null) {
            if (!silent) {
                setProblem(refusal);
            }
            return false;
        }
        settled.current = true;
        if (!silent) {
            onClose();
        }
        return true;
    };
    useOnUnmount(() => {
        if (!settled.current && !cancelledRef.current) {
            save(true);
        }
    });
    return (
        <div className="flex flex-col gap-3.5" ref={box}>
            <DateTimeField
                onDayInvalid={setDayInvalid}
                onInvalid={setTimeInvalid}
                onValue={(next) => {
                    setDateText(next);
                    setProblem(null);
                }}
                quiet={false}
                value={dateText}
                variant="stacked"
            />
            {problem === null ? null : (
                <p className="text-app-warn text-app-label" role="alert">
                    {refusalText(problem)}
                </p>
            )}
            <div className={ACTIONS}>
                <Button
                    look="panel"
                    onClick={() => {
                        cancelledRef.current = true;
                        onClose();
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {record.cancel}
                </Button>
                <Button
                    disabled={dayInvalid || timeInvalid}
                    look="panel"
                    onClick={() => {
                        save(false);
                    }}
                    size="sm"
                    type="button"
                >
                    {record.save}
                </Button>
            </div>
        </div>
    );
}
