import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange, useOnMount, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useCategoryOptions } from "@/components/dashboard/transactions/entry-form-parts";
import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { SUB_OPTION } from "@/components/ui/pick";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { useDateFormat } from "../home/format";
import { addMonths, DEFAULT_PLAN_MONTHS } from "./dialog-support";
import type { Move, Problem } from "./dialog-support";
import { AccountPick, DayField } from "./fields";
import type { PlanLine } from "./model";

const FIELD_LABEL = "text-app-muted text-app-label font-medium";
const ERROR_TEXT = "text-app-danger-text text-app-label";
const USD = "USD";

export function FieldErrorText({ children, id }: { children: ReactNode; id?: string }) {
    return (
        <FieldError className={ERROR_TEXT} id={id}>
            {children}
        </FieldError>
    );
}

interface MoneyInputProps {
    amount: number | null;
    autoFocus?: boolean;
    currency: string;
    detail?: ReactNode;
    error?: ReactNode;
    invalid?: boolean;
    label?: ReactNode;
    onAmount: (amount: number | null) => void;
    onDraft?: (pending: boolean) => void;
    replaceKey?: number;
    requiredMessage?: ReactNode;
}

/** Amount on an InputGroup with the one legal currency as fixed text. */
function MoneyInput({
    amount,
    autoFocus = false,
    currency,
    detail,
    error,
    invalid = false,
    label,
    onAmount,
    onDraft,
    replaceKey = 0,
    requiredMessage,
}: MoneyInputProps) {
    const numberLocale = useNumberLocale();
    const { form } = useIntlayer("dashboard-debts");
    const id = useId();
    const inputId = `${id}-amount`;
    const errorId = `${id}-error`;
    const input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const held = useRef(false);
    const committed = useRef({ amount, currency });
    const replace = useRef(replaceKey);
    const shown = draft ?? (amount === null ? "" : figureText(amount, currency, numberLocale));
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
    const fallback = requiredMessage ?? form.amountRequired;
    let warning: ReactNode = null;
    if (invalid) {
        warning = error ?? fallback;
    } else if (warned) {
        warning = fallback;
    }
    const bad = invalid || warned;
    return (
        <Field className="gap-1.5" data-invalid={bad ? true : undefined}>
            <FieldLabel className={FIELD_LABEL} htmlFor={inputId}>
                {label ?? form.amount}
            </FieldLabel>
            <InputGroup className="h-app-control">
                <InputGroupAddon
                    align="inline-start"
                    className="border-app-rule rounded-l-app-sm h-full cursor-default gap-0 border-r py-0 pr-2.5 pl-2.5"
                >
                    <InputGroupText className="text-app-muted text-app-label font-mono">{currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                    aria-describedby={warning ? errorId : undefined}
                    aria-invalid={bad || undefined}
                    autoComplete="off"
                    className="dash-figure text-app-body text-app-ink text-start font-mono font-medium tabular-nums"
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
            {detail ? <span className="text-app-muted text-app-caption">{detail}</span> : null}
            {warning ? <FieldErrorText id={errorId}>{warning}</FieldErrorText> : null}
        </Field>
    );
}

export function AmountField({
    amount,
    autoFocus = true,
    currency,
    detail,
    error,
    invalid,
    onAmount,
    onDraft,
    replaceKey,
    children,
}: {
    amount: number | null;
    autoFocus?: boolean;
    children?: ReactNode;
    currency: string;
    detail?: ReactNode;
    error?: ReactNode;
    invalid: boolean;
    onAmount: (amount: number | null) => void;
    onDraft?: (pending: boolean) => void;
    replaceKey?: number;
}) {
    return (
        <>
            <MoneyInput
                amount={amount}
                autoFocus={autoFocus}
                currency={currency}
                detail={detail}
                error={error}
                invalid={invalid}
                onAmount={onAmount}
                onDraft={onDraft}
                replaceKey={replaceKey}
            />
            {children}
        </>
    );
}

export function CrossField({
    amount,
    currency,
    invalid,
    onAmount,
    replaceKey,
}: {
    amount: number | null;
    currency: string;
    invalid: boolean;
    onAmount: (amount: number | null) => void;
    replaceKey?: number;
}) {
    const { form } = useIntlayer("dashboard-debts");
    return (
        <MoneyInput
            amount={amount}
            currency={currency}
            error={form.inCurrencyRequired({ currency })}
            invalid={invalid}
            label={form.inCurrency({ currency })}
            onAmount={onAmount}
            replaceKey={replaceKey}
            requiredMessage={form.inCurrencyRequired({ currency })}
        />
    );
}

export function NoteField({
    label,
    onText,
    placeholder,
    text,
}: {
    label?: string;
    onText: (text: string) => void;
    placeholder?: string;
    text: string;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const id = useId();
    return (
        <Field className="gap-1.5">
            <FieldLabel className={FIELD_LABEL} htmlFor={id}>
                {label ?? form.note}
            </FieldLabel>
            <Input
                id={id}
                onChange={(event) => onText(event.target.value)}
                placeholder={placeholder ?? form.optional.value}
                value={text}
            />
        </Field>
    );
}

export function CategoryField({
    error,
    income,
    onPick,
    placeholder,
    value,
}: {
    error: ReactNode;
    income: boolean;
    onPick: (id: string) => void;
    placeholder?: string;
    value: string | null;
}) {
    const { ledger } = useDashboard();
    const { form } = useIntlayer("dashboard-debts");
    const options = useCategoryOptions(ledger, income);
    const picked = options.find((option) => option.value === value);
    const items = options.map(({ label, value: id }) => ({ label, value: id }));
    return (
        <Field className="gap-1.5" data-invalid={error === null ? undefined : true}>
            <FieldLabel className={FIELD_LABEL}>{form.category}</FieldLabel>
            <Select
                items={items}
                onValueChange={(next) => {
                    if (next !== null) {
                        onPick(next);
                    }
                }}
                value={value}
            >
                <SelectTrigger
                    aria-invalid={error !== null || undefined}
                    aria-label={form.category.value}
                    className="min-h-app-control h-auto py-2"
                >
                    {picked?.icon}
                    <SelectValue
                        className="wrap-anywhere whitespace-normal!"
                        placeholder={placeholder ?? form.categoryPlaceholder.value}
                    />
                </SelectTrigger>
                <SelectContent>
                    {options.map((option) => (
                        <SelectItem
                            className={cn(
                                "h-auto min-h-9 wrap-anywhere whitespace-normal!",
                                option.parent ? SUB_OPTION : ""
                            )}
                            key={option.value}
                            value={option.value}
                        >
                            {option.icon}
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {error === null ? null : <FieldErrorText>{error}</FieldErrorText>}
        </Field>
    );
}

/** A day to pay back by, or none: picking one sets a payoff plan after the write. */
export function PlanDayField({
    day,
    invalid,
    label,
    note,
    onDay,
}: {
    day: string | null;
    invalid: boolean;
    label: string;
    note?: ReactNode;
    onDay: (day: string | null) => void;
}) {
    const { ledger } = useDashboard();
    const { form, plan } = useIntlayer("dashboard-debts");
    return (
        <Field className="gap-1.5" data-invalid={invalid ? true : undefined}>
            <FieldLabel className={FIELD_LABEL}>{label}</FieldLabel>
            {day === null ? (
                <Button
                    className="text-app-muted w-full justify-start px-3 font-normal"
                    onClick={() => onDay(addMonths(ledger.today, DEFAULT_PLAN_MONTHS))}
                    type="button"
                    variant="outline"
                >
                    {form.optional}
                </Button>
            ) : (
                <DayField day={day} invalid={invalid} label={label} min={addDays(ledger.today, 1)} onDay={onDay} />
            )}
            {day !== null && note ? <span className="text-app-muted text-app-caption">{note}</span> : null}
            {invalid ? <FieldErrorText>{plan.dateRequired}</FieldErrorText> : null}
        </Field>
    );
}

export function MoveFields({
    accountLabel,
    move,
    rows,
    tried,
}: {
    accountLabel: string;
    move: Move;
    rows: readonly AccountRow[];
    tried: boolean;
}) {
    const { ledger } = useDashboard();
    const { form } = useIntlayer("dashboard-debts");
    const { account, state } = move;
    const [crossReplaced, setCrossReplaced] = useState(0);
    return (
        <>
            <div className="grid min-w-0 items-start gap-3.5 sm:grid-cols-2">
                <AccountPick
                    label={accountLabel}
                    onPick={(accountId) => {
                        setCrossReplaced((count) => count + 1);
                        move.set({ accountId, cross: undefined });
                    }}
                    rows={rows}
                    value={move.account?.id ?? null}
                />
                <Field className="gap-1.5" data-invalid={state.dateInvalid ? true : undefined}>
                    <FieldLabel className={FIELD_LABEL}>{form.date}</FieldLabel>
                    <DayField
                        day={state.day}
                        invalid={state.dateInvalid}
                        label={form.date.value}
                        max={ledger.today}
                        onDay={(day) => move.set({ day })}
                        onInvalid={move.setDateInvalid}
                    />
                    {state.dateInvalid ? <FieldErrorText>{form.dateRequired}</FieldErrorText> : null}
                </Field>
            </div>
            {move.crossed && account ? (
                <CrossField
                    amount={move.crossAmount}
                    currency={account.currency}
                    invalid={tried && !(move.cross > 0)}
                    onAmount={(cross) => move.set({ cross })}
                    replaceKey={crossReplaced}
                />
            ) : null}
            {move.needsUsd ? (
                <CrossField
                    amount={state.usd}
                    currency={USD}
                    invalid={tried && !((move.usd ?? 0) > 0)}
                    onAmount={(usd) => move.set({ usd })}
                />
            ) : null}
        </>
    );
}

export function ProblemLine({ problem }: { problem: Problem }) {
    const { form } = useIntlayer("dashboard-debts");
    if (problem === null) {
        return null;
    }
    return (
        <p className={ERROR_TEXT} role="alert">
            {problem === "rateMissing" ? form.noRate : form.saveFailed}
        </p>
    );
}

export function Footer({
    children,
    dim,
    formId,
    label,
    onClose,
}: {
    children?: ReactNode;
    dim: boolean;
    formId: string;
    label: ReactNode;
    onClose: () => void;
}) {
    const { cancel } = useIntlayer("dashboard-debts");
    return (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-4">
            {children}
            <Button onClick={onClose} type="button" variant="outline">
                {cancel}
            </Button>
            <Button className={dim ? "opacity-50" : undefined} form={formId} type="submit" variant="default">
                {label}
            </Button>
        </div>
    );
}

export function DebtForm({
    children,
    formId,
    onSubmit,
}: {
    children: ReactNode;
    formId: string;
    onSubmit: (at: number) => void;
}) {
    return (
        <form
            className="flex min-w-0 flex-col gap-3.5"
            id={formId}
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                onSubmit(Date.now());
            }}
        >
            {children}
        </form>
    );
}

function PlainRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-9 items-center gap-3 border-b py-1.5 last:border-0">
            <span className="text-app-muted min-w-0 truncate">{label}</span>
            <span className="dash-figure ms-auto shrink-0 font-medium whitespace-nowrap tabular-nums">{children}</span>
        </div>
    );
}

export function AfterThis({
    balance,
    currency,
    line,
    move,
    perMonth,
    youOwe,
}: {
    balance: number;
    currency: string;
    line: PlanLine | null;
    move: Move;
    perMonth: number | null;
    youOwe: boolean;
}) {
    const { pay } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    if (!move.account && (perMonth === null || line === null)) {
        return null;
    }
    return (
        <div className="border-app-rule border-t pt-1.5">
            {move.account ? (
                <PlainRow label={pay.accountAfter({ account: move.account.name })}>
                    {money(
                        roundMoney(
                            move.account.balance - (youOwe ? move.cross : -move.cross),
                            decimalsFor(move.account.currency)
                        ),
                        move.account.currency
                    )}
                </PlainRow>
            ) : null}
            {perMonth !== null && line ? (
                <PlainRow label={pay.until({ date: date.day(line.targetDay) })}>
                    {(line.pace?.monthsLeft ?? 0) <= 1
                        ? money(Math.min(perMonth, balance), currency)
                        : pay.perMonth({ amount: money(perMonth, currency) })}
                </PlainRow>
            ) : null}
        </div>
    );
}
