import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { useMoneyField } from "@/components/ui/use-money-field";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { useDateFormat } from "../home/format";
import type { Move, Problem } from "./dialog-support";
import { AccountPick, DayField } from "./fields";
import type { PlanLine } from "./model";

const FIELD_LABEL = "text-app-muted text-app-label font-medium";
const ERROR_TEXT = "text-destructive text-app-label";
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
    const { form } = useIntlayer("dashboard-debts");
    const id = useId();
    const inputId = `${id}-amount`;
    const errorId = `${id}-error`;
    const input = useRef<HTMLInputElement>(null);
    useOnMount(() => {
        if (autoFocus) {
            input.current?.focus();
            input.current?.select();
        }
    });
    const { blur, focus, paste, shown, typed, warned } = useMoneyField({
        amount,
        currency,
        input,
        onAmount,
        onDraft,
        keepPending: true,
        replaceKey,
    });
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
            <InputGroup>
                <InputGroupAddon
                    align="inline-start"
                    className="border-app-rule rounded-l-app-md h-full cursor-default gap-0 border-r py-0 pr-2.5 pl-2.5"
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
                <Field className="gap-1.5">
                    <FieldLabel className={FIELD_LABEL}>{accountLabel}</FieldLabel>
                    <AccountPick
                        label={accountLabel}
                        onPick={(accountId) => {
                            setCrossReplaced((count) => count + 1);
                            move.set({ accountId, cross: undefined });
                        }}
                        rows={rows}
                        value={move.account?.id ?? null}
                    />
                </Field>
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
