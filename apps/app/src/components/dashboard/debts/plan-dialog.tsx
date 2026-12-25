import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { CapStatus } from "@/components/dashboard/paywall/cap-copy";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays } from "@/lib/ledger";
import { ledgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";

import { targetInstant } from "../goals/model";
import { useDateFormat } from "../home/format";
import { DebtShell } from "./dialog-shell";
import { addMonths, DEFAULT_PLAN_MONTHS, usePayoffPlanGate, useWrite } from "./dialog-support";
import { DayField } from "./fields";
import { planAsk } from "./model";
import type { DebtRow } from "./model";
import { DebtForm, FieldErrorText } from "./money-fields";
import { plansFor } from "./new-debt-write";
import { liveLine, useRemovePlan } from "./parts";
import { payoffPlanRows } from "./writes";

const PLAN_MONTHS = [DEFAULT_PLAN_MONTHS, 3, 4, 6, 12] as const;
const FIELD_LABEL = "text-app-muted text-app-label font-medium";

function usePlanAsk() {
    const { ledger } = useDashboard();
    const { plan } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    return (balance: number, currency: string, day: string): ReactNode => {
        const pace = planAsk(balance, ledger.today, day, currency);
        const amount = money(pace?.perMonth ?? Math.abs(balance), currency);
        return pace && pace.monthsLeft > 0
            ? plan.perMonth({ amount, date: date.day(day) })
            : plan.by({ amount, date: date.day(day) });
    };
}

function SummaryRow({ label, value }: { label: ReactNode; value: ReactNode }) {
    return (
        <div className="border-app-rule text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-1.5 last:border-0">
            <span className="text-app-muted min-w-0">{label}</span>
            <span className="text-app-ink min-w-0 text-end">{value}</span>
        </div>
    );
}

export function PlanDialog({
    onClose,
    onExited,
    open,
    row,
}: {
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    row: DebtRow;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const { actions, cancel, form, kpi, plan } = useIntlayer("dashboard-debts");
    const { getPro } = useIntlayer("paywall");
    const write = useWrite();
    const removePlan = useRemovePlan();
    const ask = usePlanAsk();
    const payoff = usePayoffPlanGate();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const formId = useId();
    const dayRef = useRef<HTMLDivElement>(null);
    const { account } = row;
    const live = liveLine(row);
    const [day, setDay] = useState(live?.targetDay ?? addMonths(ledger.today, DEFAULT_PLAN_MONTHS));
    const [problem, setProblem] = useState<"noRate" | null>(null);
    const chooseDay = (next: string) => {
        setProblem(null);
        setDay(next);
    };
    // A live plan is an edit and never capped; a new one is checked against the plans of the other accounts.
    const capped = live === null && payoff.full(account.id);
    const late = day <= ledger.today;
    const presetLabel = (months: number) => {
        const target = addMonths(ledger.today, months);
        return target.slice(0, 4) === ledger.today.slice(0, 4) ? date.day(target) : date.full(target);
    };
    const preset = PLAN_MONTHS.find((months) => addMonths(ledger.today, months) === day) ?? null;
    let label: string = form.payBackBy.value;
    if (row.card) {
        label = plan.payOffBy.value;
    } else if (row.standing === "owesYou") {
        label = form.getBackBy.value;
    }
    const submit = (at: number) => {
        setProblem(null);
        if (late) {
            return;
        }
        if (live === null && payoff.full(account.id)) {
            onClose();
            openPaywall("payoff_plans");
            return;
        }
        const current = { ...ledger, books: ledgerBooks(db) };
        const rows = payoffPlanRows(
            current.books,
            { accountId: account.id, balance: account.balance, currency: account.currency, name: account.name },
            plansFor(current, row),
            targetInstant(ledger, day),
            crypto.randomUUID(),
            at
        );
        if (rows === null) {
            setProblem("noRate");
            return;
        }
        void write(rows, plan.saved.value);
        onClose();
    };
    const disabled = late || problem !== null;
    return (
        <DebtShell
            footer={
                capped ? (
                    <>
                        <Button onClick={onClose} type="button" variant="outline">
                            {cancel}
                        </Button>
                        <Button
                            onClick={() => {
                                onClose();
                                openPaywall("payoff_plans");
                            }}
                            type="button"
                            variant="default"
                        >
                            {getPro}
                        </Button>
                    </>
                ) : (
                    <>
                        <Button onClick={onClose} type="button" variant="outline">
                            {cancel}
                        </Button>
                        <Button
                            className={disabled ? "opacity-50" : undefined}
                            disabled={disabled}
                            form={formId}
                            type="submit"
                            variant="default"
                        >
                            {plan.save}
                        </Button>
                    </>
                )
            }
            footerLead={
                live ? (
                    <Button
                        className="text-app-danger-text hover:text-app-danger-text px-2 max-sm:px-0"
                        onClick={() => {
                            removePlan(account.id);
                            onClose();
                        }}
                        type="button"
                        variant="ghost"
                    >
                        {actions.removePlan}
                    </Button>
                ) : undefined
            }
            initialFocus={() => dayRef.current?.querySelector<HTMLElement>("button, input") ?? null}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={live ? plan.title : plan.setTitle}
        >
            <DebtForm formId={formId} onSubmit={submit}>
                <Field className="gap-1.5" data-invalid={late ? true : undefined}>
                    <FieldLabel className={FIELD_LABEL}>{label}</FieldLabel>
                    <div ref={dayRef}>
                        <DayField
                            day={day}
                            invalid={late}
                            label={label}
                            min={addDays(ledger.today, 1)}
                            onDay={chooseDay}
                        />
                    </div>
                    {late ? <FieldErrorText>{plan.dateRequired}</FieldErrorText> : null}
                </Field>
                <ToggleGroup
                    aria-label={label}
                    className="w-full"
                    onValueChange={(next) => {
                        const picked = PLAN_MONTHS.find((months) => String(months) === next[0]);
                        if (picked !== undefined) {
                            chooseDay(addMonths(ledger.today, picked));
                        }
                    }}
                    value={preset === null ? [] : [String(preset)]}
                    variant="segmented"
                >
                    {PLAN_MONTHS.map((months) => (
                        <ToggleGroupItem
                            className="text-app-label h-auto min-h-8 min-w-0 px-1 py-1.5 whitespace-normal"
                            key={months}
                            value={String(months)}
                        >
                            {presetLabel(months)}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <div className="border-app-rule flex flex-col border-t pt-1.5">
                    <SummaryRow
                        label={
                            <>
                                {row.standing === "owesYou" ? kpi.owesYou : kpi.youOwe} · {account.name}
                            </>
                        }
                        value={
                            <span className="dash-figure font-medium tabular-nums">
                                {money(row.amount, account.currency)}
                            </span>
                        }
                    />
                    <SummaryRow label={plan.plan} value={late ? "–" : ask(account.balance, account.currency, day)} />
                </div>
                {problem === null ? null : (
                    <p className="text-app-danger-text text-app-label" role="alert">
                        {plan.noRate}
                    </p>
                )}
                {capped ? <CapStatus count={payoff.used(account.id)} trigger="payoff_plans" /> : null}
            </DebtForm>
        </DebtShell>
    );
}
