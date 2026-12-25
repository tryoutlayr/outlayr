import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useWhen } from "@outlayr/shared/lifecycle";
import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { useDateFormat } from "@/components/dashboard/home/format";
import { FormShell } from "@/components/dashboard/recurring/dialog-shell";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { anyPendingDraft, useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { wallInstant, wallText } from "@/lib/entry-writes";
import { freePayments } from "@/lib/installment-allocations";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { newTransferProblem, newTransferValues, transferAccounts } from "@/lib/transfer-create";

import { AmountField, DayInput, FeeEditor, Intro, SummaryRow } from "./dialog-fields";
import type { DialogState } from "./dialog-fields";
import type { PaymentDraft } from "./flow-context";
import { leftAfterPaying, openRows, owingAfter, planById, planViews } from "./model";
import type { InstallmentView, PlanView } from "./model";
import type { PayProblem } from "./pay-writes";
import { savePayment, transferValues } from "./pay-writes";
import { usePaymentCommit } from "./payment-notices";
import { NONE, PAID, SourcePick, useSources } from "./payment-source";

function PaymentIntro({
    amount,
    all,
    first,
    owed,
    target,
    view,
}: {
    amount: number;
    all: boolean;
    first: number;
    owed: number;
    target: InstallmentView;
    view: PlanView;
}) {
    const { pay, row: dialogRow } = useIntlayer("dashboard-installments-dialogs");
    const { row } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const format = (value: number) => money(value, view.currency);
    const open = openRows(view);
    const { count } = view;
    const index = target.sequence;
    const day = date.day(target.day);
    const late = target.overdue ? pay.overdue.value : null;
    if (all) {
        return (
            <Intro
                view={view}
                title={pay.pending({ count: open.length })}
                detail={pay.range({ from: day, to: date.day(open.at(-1)?.day ?? target.day) })}
                amount={format(owed)}
                late={view.overdue ? `${pay.overdue.value} · ${format(view.overdue.amount)}` : null}
            />
        );
    }
    const [, second] = open;
    const rest = roundMoney(amount - first, decimalsFor(view.currency));
    if (index > 0 && second && second.sequence > 0 && rest > 0 && rest <= second.remaining) {
        return (
            <Intro
                view={view}
                title={dialogRow.installmentsTwo({
                    count,
                    first: index,
                    second: second.sequence,
                })}
                detail={`${day} · ${format(first)} + ${date.day(second.day)} · ${format(rest)}`}
                amount={format(amount)}
                late={late ? `${late} · ${format(first)}` : null}
            />
        );
    }
    return (
        <Intro
            view={view}
            title={target.sequence === 0 ? row.upfront : row.installment({ count, index })}
            detail={target.covered ? `${day} · ${pay.paid({ amount: format(target.covered) }).value}` : day}
            amount={format(first)}
            late={late}
        />
    );
}

interface PayProps {
    all: boolean;
    draft?: PaymentDraft;
    feeFirst: boolean;
    target: InstallmentView;
    view: PlanView;
}

function usePaymentForm({ all, draft, feeFirst, target, view }: PayProps) {
    const { ledger } = useDashboard();
    const { currency } = view;
    const decimals = decimalsFor(currency);
    const { sources, payments } = useSources(view);
    const [input, setInput] = useState<PaymentDraft>(() => {
        if (draft) {
            return draft;
        }
        const openedAt = Date.now();
        const preferred = newTransferValues(ledger, view.account.id, 0, openedAt).fromId;
        return {
            day: ledger.today,
            feeAmount: target.fee || null,
            feeOpen: feeFirst || target.fee > 0,
            openedAt,
            originalFee: target.fee,
            originalRemaining: target.remaining,
            sourceId: sources.find((item) => item.id === preferred)?.id ?? sources[0]?.id ?? NONE,
            typed: undefined,
            typedLeaves: undefined,
        };
    });
    const { sourceId, day, feeAmount, openedAt, typed, typedLeaves } = input;
    const [dayInvalid, setDayInvalid] = useState(false);
    const [problem, setProblem] = useState<PayProblem | null>(null);
    const update = (patch: Partial<PaymentDraft>) => {
        setInput((last) => ({ ...last, ...patch }));
        setProblem(null);
    };
    const amountDraft = useAmountDraft();
    const feeDraft = useAmountDraft();
    const leavesDraft = useAmountDraft();
    const fee = feeAmount ?? 0;
    const feeDelta = all ? 0 : roundMoney(fee - target.fee, decimals);
    const owed = roundMoney(view.left + feeDelta, decimals);
    const first = Math.max(0, roundMoney(target.remaining + feeDelta, decimals));
    const suggested = all ? owed : first;
    const source = sources.find((item) => item.id === sourceId) ?? null;
    const payment = payments.find((item) => PAID + item.transferId === sourceId);
    const missing = sourceId !== NONE && !source && !payment;
    const entered = typed === undefined ? suggested : typed;
    const shown = payment ? Math.min(suggested, payment.free) : entered;
    const amount = shown ?? 0;
    const dateText = `${day}T${wallText(openedAt, ledger).split("T")[1] ?? "12:00"}`;
    const { leaves, values } = transferValues(ledger, { amount: shown, dateText, leaves: typedLeaves, source, view });

    const pending = anyPendingDraft(amountDraft, leavesDraft, feeDraft);
    const validation = usePaymentValidation({
        amount,
        currency,
        dayInvalid: !payment && dayInvalid,
        owed,
        problem,
        source,
        values,
    });
    return {
        input,
        update,
        sources,
        payments,
        setDayInvalid,
        amountDraft,
        feeDraft,
        leavesDraft,
        fee,
        feeDelta,
        owed,
        first,
        source,
        payment,
        missing,
        shown,
        amount,
        dateText,
        leaves,
        values,
        setProblem,
        ...validation,
        invalid: validation.invalid || pending || missing,
    };
}

function usePaymentValidation({
    amount,
    currency,
    dayInvalid,
    owed,
    problem,
    source,
    values,
}: {
    amount: number;
    currency: string;
    dayInvalid: boolean;
    owed: number;
    problem: PayProblem | null;
    source: ReturnType<typeof useSources>["sources"][number] | null;
    values: ReturnType<typeof transferValues>["values"];
}) {
    const { ledger } = useDashboard();
    const { pay } = useIntlayer("dashboard-installments-dialogs");
    const { money } = useDisplayFormat();
    const format = (value: number) => money(value, currency);
    const cross = source && source.currency !== currency;
    const transferProblem = source && amount > 0 ? newTransferProblem(ledger, values) : null;
    const noRate = problem === "rateMissing" || transferProblem === "rateMissing";
    const invalidDate = dayInvalid || problem === "date";
    const amountRequired = pay.amountRequired({ zero: format(0) });
    const over = amount > owed || problem === "over";
    const required = amount <= 0 || problem === "amount" ? amountRequired : null;
    const error = over ? pay.overLeft({ amount: format(owed) }) : required;

    const invalid = Boolean(error || noRate || invalidDate || transferProblem);

    const rateError = noRate ? pay.noRate : null;
    const leavesError =
        rateError ??
        (source && transferProblem === "amount" && amount > 0
            ? pay.amountRequired({ zero: money(0, source.currency) })
            : null);
    return { cross, invalidDate, error, invalid, rateError, leavesError };
}

export function PayDialog({ all, draft, feeFirst, target, view, ...dialog }: DialogState & PayProps) {
    const { ledger } = useDashboard();
    const { current, noticesFor } = usePaymentCommit();
    const { cancel, pay } = useIntlayer("dashboard-installments-dialogs");
    const { fee: feeCopy, pay: paymentCopy } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const { currency, name } = view;
    const format = (value: number) => money(value, currency);
    const formId = useId();
    const {
        input,
        update,
        sources,
        payments,
        setDayInvalid,
        amountDraft,
        feeDraft,
        leavesDraft,
        fee,
        feeDelta,
        owed,
        first,
        source,
        payment,
        missing,
        shown,
        amount,
        dateText,
        leaves,
        values,
        setProblem,
        cross,
        invalidDate,
        error,
        invalid,
        rateError,
        leavesError,
    } = usePaymentForm({ all, draft, feeFirst, target, view });
    const { sourceId, day, feeAmount, feeOpen } = input;
    const next = owingAfter(view, amount, all ? null : { add: feeDelta, id: target.id });
    const left = leftAfterPaying({ currency, left: owed }, amount);
    const sent = cross ? (leaves ?? 0) : amount;
    const late = next && next.day < ledger.today;
    let nextAmount = "–";
    if (!invalid && next) {
        nextAmount = late ? format(next.remaining) : `${date.day(next.day)} · ${format(next.remaining)}`;
    }
    const changed = () => {
        toast(pay.changed.value);
        dialog.onClose();
    };
    useWhen(dialog.open && missing, () => {
        changed();
        return undefined;
    });
    const submit = (at: number) => {
        if (invalid || !dialog.open) {
            return;
        }
        const latest = current();
        const fresh = planById(planViews(latest), view.id);
        // A sync must never retarget the edited fee or turn a vanished account into an outside payment.
        if (
            !fresh?.next ||
            fresh.next.id !== target.id ||
            fresh.next.fee !== target.fee ||
            fresh.next.remaining !== target.remaining ||
            fresh.left !== view.left ||
            fresh.currency !== currency ||
            fresh.account.id !== view.account.id
        ) {
            changed();
            return;
        }
        if (
            source &&
            !transferAccounts(latest.books).some(
                (item) => item.localId === source.id && item.currency === source.currency
            )
        ) {
            changed();
            return;
        }
        if (payment) {
            const available = freePayments(latest.books, view.id, at).find(
                (item) => item.transferId === payment.transferId
            );
            if (!available || available.free < amount) {
                changed();
                return;
            }
        }
        const result = savePayment(
            latest,
            {
                amount,
                date: day === ledger.today ? at : wallInstant(dateText, ledger),
                fee: { amount: fee, changed: feeDelta !== 0, note: feeCopy.note({ order: name }).value },
                owed,
                paid: payment ?? null,
                source,
                target: all ? null : fresh.next,
                values,
                view: fresh,
            },
            at,
            noticesFor({
                amount,
                applied: Boolean(payment),
                left,
                next,
                view,
                flow: {
                    kind: all ? "payAll" : "pay",
                    planId: view.id,
                    installmentId: target.id,
                    draft: input,
                },
            })
        );
        if ("problem" in result) {
            setProblem(result.problem);
            return;
        }
        dialog.onClose();
    };
    const title = all ? pay.allTitle({ name }) : pay.title({ account: name });
    const action = payment ? pay.apply({ amount: format(amount) }) : paymentCopy.submit({ amount: format(amount) });

    return (
        <FormShell
            {...dialog}
            title={payment ? pay.applyTitle({ name }) : title}
            footer={
                <>
                    <Button type="button" variant="outline" onClick={dialog.onClose}>
                        {cancel}
                    </Button>
                    <Button disabled={invalid || !dialog.open} form={formId} type="submit" variant="default">
                        {invalid ? paymentCopy.submitEmpty : action}
                    </Button>
                </>
            }
        >
            <PaymentIntro
                all={all}
                amount={invalid ? 0 : amount}
                first={first}
                owed={owed}
                target={target}
                view={view}
            />
            <form
                className="flex min-w-0 flex-col gap-3.5"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    // oxlint-disable-next-line react/purity -- runs on submit, not during render.
                    submit(Date.now());
                }}
            >
                <AmountField
                    key={payment?.transferId ?? "new"}
                    amount={shown}
                    autoFocus
                    currency={currency}
                    disabled={Boolean(payment)}
                    error={error ?? (cross ? null : rateError)}
                    label={pay.amount}
                    onAmount={(typed) => update({ typed })}
                    onDraft={amountDraft.report}
                />
                <div className={payment ? "min-w-0" : "grid min-w-0 items-start gap-3.5 sm:grid-cols-2"}>
                    <SourcePick
                        currency={currency}
                        onPick={(id) => {
                            update({ sourceId: id, typedLeaves: undefined });
                            if (id.startsWith(PAID)) {
                                setDayInvalid(false);
                            }
                        }}
                        payments={payments}
                        sources={sources}
                        value={sourceId}
                    />
                    {payment ? null : (
                        <DayInput
                            label={pay.date.value}
                            day={day}
                            max={ledger.today}
                            invalid={invalidDate}
                            onDay={(value) => update({ day: value })}
                            onInvalid={setDayInvalid}
                        />
                    )}
                </div>
                {payment || sourceId === NONE ? (
                    <p className="text-app-muted text-app-label -mt-2">
                        {payment ? pay.free({ free: format(payment.free) }) : pay.noneHint}
                    </p>
                ) : null}
                {source && cross ? (
                    <AmountField
                        key={source.id}
                        amount={leaves}
                        currency={source.currency}
                        label={pay.leaves({ account: source.name })}
                        error={leavesError}
                        onAmount={(typedLeaves) => update({ typedLeaves })}
                        onDraft={leavesDraft.report}
                    />
                ) : null}
                {all ? null : (
                    <FeeEditor
                        amount={feeAmount}
                        currency={currency}
                        onAmount={(value) => update({ feeAmount: value })}
                        onDraft={feeDraft.report}
                        onOpen={(value) => update({ feeOpen: value })}
                        open={feeOpen}
                        saved={target.fee}
                    />
                )}
                <div className="border-app-rule border-y pb-2">
                    {source ? (
                        <SummaryRow label={pay.accountAfter({ account: source.name })}>
                            {invalid
                                ? "–"
                                : money(
                                      roundMoney(source.balance - sent, decimalsFor(source.currency)),
                                      source.currency
                                  )}
                        </SummaryRow>
                    ) : null}
                    <SummaryRow label={pay.leftAfter({ name })}>{invalid ? "–" : format(left)}</SummaryRow>
                    {invalid || next ? (
                        <SummaryRow label={late ? pay.stillOverdue : pay.next}>{nextAmount}</SummaryRow>
                    ) : null}
                </div>
            </form>
        </FormShell>
    );
}
