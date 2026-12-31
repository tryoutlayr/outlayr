import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useWhen } from "@outlayr/shared/lifecycle";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { ConfirmShell, FormShell, usePhoneDialog } from "@/components/dashboard/recurring/dialog-shell";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { anyPendingDraft, useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { startOfDay } from "@/lib/dashboard-series-ledger";
import { deletedInstallment, editedInstallment, feeRows, pendingDeletion } from "@/lib/installment-writes";
import type { CommitRow } from "@/lib/ledger-committer";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { AmountField, DayInput, FeeEditor, Intro, notices, SummaryRow } from "./dialog-fields";
import type { DialogState } from "./dialog-fields";
import type { InstallmentFlow } from "./flow-context";
import { openRows, planById, planViews } from "./model";
import type { InstallmentView, PlanView } from "./model";
import { PayDialog } from "./pay-dialog";

export function useDeleteInstallment() {
    const committer = useLedgerCommitter(notices);
    const { edit, failed } = useIntlayer("dashboard-installments-dialogs");
    const { row } = useIntlayer("dashboard-installments");
    return (view: PlanView, item: InstallmentView) => {
        const current = committer.current();
        const found = planById(planViews(current), view.id)?.rows.find((each) => each.id === item.id);
        if (!found || found.status === "paid") {
            return;
        }
        const installment =
            item.sequence === 0 ? row.upfront : row.installment({ count: view.count, index: item.sequence });
        committer.commitWithUndo(deletedInstallment(current.books, item.id, Date.now()), {
            failed: failed.value,
            text: edit.deleted({ installment: installment.value }).value,
        });
    };
}

function EditInstallment({ item, view, ...dialog }: DialogState & { item: InstallmentView; view: PlanView }) {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter(notices);
    const { cancel, edit, failed, pay } = useIntlayer("dashboard-installments-dialogs");
    const { fee: feeCopy } = useIntlayer("dashboard-installments");
    const remove = useDeleteInstallment();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const phone = usePhoneDialog();
    const formId = useId();
    const { currency, name } = view;
    const format = (value: number) => money(value, currency);
    const decimals = decimalsFor(currency);
    const [day, setDay] = useState(item.day);
    const [dayInvalid, setDayInvalid] = useState(false);
    const [typed, setTyped] = useState<number | null>(item.amount);
    const [feeOpen, setFeeOpen] = useState(item.fee > 0);
    const [feeAmount, setFeeAmount] = useState<number | null>(item.fee || null);
    const amountDraft = useAmountDraft();
    const feeDraft = useAmountDraft();
    const amount = typed ?? 0;
    const fee = feeAmount ?? 0;
    const remaining = Math.max(0, roundMoney(amount + fee - item.covered, decimals));
    const invalid = !(amount > 0) || dayInvalid || anyPendingDraft(amountDraft, feeDraft);
    const submit = (at: number) => {
        if (invalid || !dialog.open) {
            return;
        }
        const current = committer.current();
        const { books } = current;
        const doc = books.installments.find((row) => row.localId === item.id && row.deletedAt === null);
        if (!doc) {
            dialog.onClose();
            return;
        }
        const dueDate = day === item.day ? doc.dueDate : startOfDay(ledger, day);
        const rows: CommitRow[] = [];
        if (amount !== item.amount || dueDate !== doc.dueDate) {
            rows.push(...editedInstallment(books, item.id, { amount, dueDate }, at));
        }
        if (roundMoney(fee - item.fee, decimals) !== 0) {
            rows.push(
                ...feeRows(current, view, item.id, { amount: fee, note: feeCopy.note({ order: name }).value }, at)
            );
        }
        if (rows.length) {
            void committer.commit(rows, { failed: failed.value, saved: edit.saved.value });
        }
        dialog.onClose();
    };
    const deleteButton =
        item.status === "paid" ? null : (
            <Button
                type="button"
                variant="destructive"
                className="max-sm:h-11 max-sm:w-full"
                onClick={() => {
                    remove(view, item);
                    dialog.onClose();
                }}
            >
                {edit.delete}
            </Button>
        );
    return (
        <FormShell
            {...dialog}
            title={edit.title}
            footerLead={phone ? undefined : deleteButton}
            footer={
                <>
                    <Button onClick={dialog.onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button disabled={invalid || !dialog.open} form={formId} type="submit" variant="default">
                        {edit.save}
                    </Button>
                </>
            }
        >
            <Intro
                view={view}
                title={
                    item.sequence === 0
                        ? pay.subtitleUpfront({ name })
                        : pay.subtitle({
                              name,
                              index: item.sequence,
                              count: view.count,
                          })
                }
                detail={
                    item.covered
                        ? `${date.day(day)} · ${pay.paid({ amount: format(item.covered) }).value}`
                        : date.day(day)
                }
                amount={format(remaining)}
                late={remaining > 0 && day < ledger.today ? pay.overdue : null}
            />
            <form
                className="flex min-w-0 flex-col gap-3.5"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    submit(Date.now());
                }}
            >
                <div className="grid min-w-0 items-start gap-3.5 sm:grid-cols-2">
                    <DayInput
                        day={day}
                        label={edit.due.value}
                        invalid={dayInvalid}
                        onDay={setDay}
                        onInvalid={setDayInvalid}
                    />
                    <AmountField
                        amount={typed}
                        currency={currency}
                        label={pay.amount}
                        error={amount > 0 ? null : pay.amountRequired({ zero: format(0) })}
                        onAmount={setTyped}
                        onDraft={amountDraft.report}
                    />
                </div>
                <FeeEditor
                    amount={feeAmount}
                    currency={currency}
                    onAmount={setFeeAmount}
                    onDraft={feeDraft.report}
                    onOpen={setFeeOpen}
                    open={feeOpen}
                    saved={item.fee}
                />
                {invalid ? null : (
                    <div className="border-app-rule border-t">
                        {fee > 0 ? (
                            <>
                                <SummaryRow label={edit.installment}>{format(amount)}</SummaryRow>
                                <SummaryRow label={feeCopy.label}>+{format(fee)}</SummaryRow>
                                {item.covered > 0 ? (
                                    <SummaryRow label={pay.alreadyPaid}>−{format(item.covered)}</SummaryRow>
                                ) : null}
                            </>
                        ) : null}
                        <SummaryRow label={edit.remaining}>{format(remaining)}</SummaryRow>
                    </div>
                )}
            </form>
            {phone ? deleteButton : null}
        </FormShell>
    );
}

function DeletePending({ view, ...dialog }: DialogState & { view: PlanView }) {
    const committer = useLedgerCommitter(notices);
    const { cancel, deletePending: copy, failed } = useIntlayer("dashboard-installments-dialogs");
    const { money } = useDisplayFormat();
    const navigate = useNavigate();
    const count = openRows(view).length;
    const whole = view.paid === 0;
    const fields = { amount: money(view.left, view.currency), name: view.name, paid: money(view.paid, view.currency) };
    let body = copy.body({ ...fields, count });
    if (whole) {
        body = copy.whole({ account: view.account.name, amount: money(view.price, view.currency), name: view.name });
    } else if (count === 1) {
        body = copy.bodyOne(fields);
    }
    const remove = () => {
        const current = committer.current();
        const fresh = planById(planViews(current), view.id);
        dialog.onClose();
        if (!fresh || fresh.paid !== view.paid || fresh.left !== view.left) {
            toast.error(failed.value);
            return;
        }
        committer.commitWithUndo(pendingDeletion(current.books, fresh, Date.now()), {
            after: whole
                ? navigate({ to: "/installments", viewTransition: viewTransition("push-left", { back: true }) })
                : undefined,
            failed: failed.value,
            text: copy.done({ name: view.name }).value,
        });
    };
    return (
        <ConfirmShell
            {...dialog}
            title={copy.title}
            footer={
                <>
                    <Button onClick={dialog.onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button disabled={!dialog.open} onClick={remove} type="button" variant="destructive">
                        {copy.confirm}
                    </Button>
                </>
            }
        >
            {body}
        </ConfirmShell>
    );
}

export function InstallmentDialogs({ flow, ...dialog }: DialogState & { flow: InstallmentFlow }) {
    const { ledger } = useDashboard();
    const { pay } = useIntlayer("dashboard-installments-dialogs");
    const current = planById(planViews(ledger), flow.planId);
    const [initial] = useState(current);
    const paying = flow.kind === "pay" || flow.kind === "payAll";
    const pinned = flow.installmentId ?? initial?.next?.id;
    const moved =
        paying &&
        (!current?.next ||
            current.next.id !== pinned ||
            current.next.fee !== (flow.draft?.originalFee ?? initial?.next?.fee) ||
            current.next.remaining !== (flow.draft?.originalRemaining ?? initial?.next?.remaining) ||
            current.currency !== initial?.currency);
    const gone = !current || (flow.kind === "edit" && !current.rows.some((row) => row.id === flow.installmentId));
    useWhen(dialog.open && (gone || moved), () => {
        if (paying) {
            toast(pay.changed.value);
        }
        dialog.onClose();
        return undefined;
    });
    const view = dialog.open && !moved ? current : initial;
    if (!view || (dialog.open && moved)) {
        return null;
    }
    switch (flow.kind) {
        case "pay":
        case "payAll": {
            return view.next ? (
                <PayDialog
                    {...dialog}
                    all={flow.kind === "payAll"}
                    draft={flow.draft}
                    feeFirst={flow.fee === true}
                    target={view.next}
                    view={view}
                />
            ) : null;
        }
        case "edit": {
            const item = view.rows.find((row) => row.id === flow.installmentId);
            return item ? <EditInstallment {...dialog} item={item} view={view} /> : null;
        }
        case "deletePending": {
            return <DeletePending {...dialog} view={view} />;
        }
        default: {
            const unhandled: never = flow;
            return unhandled;
        }
    }
}
