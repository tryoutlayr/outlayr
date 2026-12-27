import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { MoneyGroup } from "@/components/dashboard/accounts/money-group";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import { DateField } from "@/components/ui/date-field";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { useDisplayFormat } from "@/lib/ledger-settings";

import type { PlanView } from "./model";

export interface DialogState {
    open: boolean;
    onClose: () => void;
    onExited: () => void;
}

export const notices = { holdMs: 6000, tone: "success" } as const;

export function SummaryRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-9 items-center justify-between gap-3 border-b py-1 last:border-0 last:font-medium">
            <span className="min-w-0 wrap-anywhere">{label}</span>
            <span className="dash-figure text-right font-mono">{children}</span>
        </div>
    );
}

export function Intro({
    title,
    detail,
    amount,
    late,
    view,
}: {
    title: ReactNode;
    detail: ReactNode;
    amount: string;
    late: ReactNode;
    view: PlanView;
}) {
    const progress = view.scheduled > 0 ? Math.min(100, (100 * view.paid) / view.scheduled) : 0;
    return (
        <div className="flex flex-col gap-2">
            <div className="text-app-body flex justify-between gap-3">
                <div className="min-w-0 wrap-anywhere">
                    <div className="font-medium">{title}</div>
                    <div className="text-app-muted text-app-label dash-figure font-mono">{detail}</div>
                </div>
                <div className="dash-figure text-right font-mono">
                    <div className="font-medium">{amount}</div>
                    {late ? <div className="text-app-warn text-app-label">{late}</div> : null}
                </div>
            </div>
            <div aria-hidden className="bg-app-strong relative h-1.5 overflow-hidden rounded-full">
                <ChartSpan className="bg-app-ink block h-full rounded-full opacity-85" value={progress} />
                <div
                    className="absolute inset-0"
                    style={{
                        backgroundImage: "linear-gradient(to left, var(--color-app-group) 2px, transparent 2px)",
                        backgroundSize: `${100 / Math.max(1, view.count)}% 100%`,
                    }}
                />
            </div>
        </div>
    );
}

export function DayInput({
    day,
    invalid,
    label,
    max,
    onDay,
    onInvalid,
}: {
    day: string;
    invalid: boolean;
    label: string;
    max?: string;
    onDay: (day: string) => void;
    onInvalid: (invalid: boolean) => void;
}) {
    const { pay } = useIntlayer("dashboard-installments-dialogs");
    return (
        <Field className="min-w-0 gap-1.5" data-invalid={invalid || undefined}>
            <FieldLabel>{label}</FieldLabel>
            <DateField
                ariaLabel={label}
                invalid={invalid}
                max={max}
                onInvalid={onInvalid}
                onValue={onDay}
                trailing
                value={day}
            />
            {invalid ? <FieldError>{pay.dateRequired}</FieldError> : null}
        </Field>
    );
}

export function AmountField({
    amount,
    autoFocus,
    currency,
    disabled,
    error,
    label,
    onAmount,
    onDraft,
}: {
    amount: number | null;
    currency: string;
    autoFocus?: boolean;
    disabled?: boolean;
    error?: ReactNode;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    onDraft: (pending: boolean) => void;
}) {
    return (
        <fieldset
            disabled={disabled}
            className="[&_[data-slot=input-group-addon]]:border-app-rule min-w-0 [&_[data-slot=input-group-addon]]:h-full [&_[data-slot=input-group-addon]]:border-r [&_input]:text-right"
        >
            <MoneyGroup
                amount={amount}
                autoFocus={autoFocus}
                codes={[currency]}
                currency={currency}
                invalid={Boolean(error)}
                error={error}
                label={label}
                onAmount={onAmount}
                onDraft={onDraft}
                onCurrency={() => undefined}
            />
        </fieldset>
    );
}

export function FeeEditor({
    amount,
    currency,
    onAmount,
    onDraft,
    onOpen,
    open,
    saved,
}: {
    amount: number | null;
    currency: string;
    onAmount: (amount: number | null) => void;
    onDraft: (pending: boolean) => void;
    onOpen: (open: boolean) => void;
    open: boolean;
    saved: number;
}) {
    const {
        fee: { remove },
        pay,
    } = useIntlayer("dashboard-installments-dialogs");
    const { fee } = useIntlayer("dashboard-installments");
    const { money } = useDisplayFormat();
    if (!open) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <Button className="-ms-2" onClick={() => onOpen(true)} type="button" variant="ghost" size="sm">
                    <HugeiconsIcon icon={Add01Icon} size={16} />
                    {fee.add}
                </Button>
                {saved > 0 ? (
                    <span className="text-app-label text-app-muted">
                        {pay.removed({ amount: money(saved, currency) })}
                    </span>
                ) : null}
            </div>
        );
    }
    return (
        <div className="flex min-w-0 items-end gap-2">
            <div className="[&_[data-slot=input-group-addon]]:border-app-rule min-w-0 flex-1 [&_[data-slot=input-group-addon]]:h-full [&_[data-slot=input-group-addon]]:border-r [&_[data-slot=input-group-addon]]:pe-2.5 [&_input]:text-right">
                <MoneyGroup
                    amount={amount}
                    codes={[currency]}
                    currency={currency}
                    label={fee.label}
                    onAmount={onAmount}
                    onDraft={onDraft}
                />
            </div>
            <Button
                aria-label={remove.value}
                className="size-app-control"
                onClick={() => {
                    onAmount(null);
                    onOpen(false);
                }}
                size="icon"
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon icon={Cancel01Icon} size={16} />
            </Button>
        </div>
    );
}
