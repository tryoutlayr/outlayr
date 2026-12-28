import { decimalsFor } from "@outlayr/money/currency";
import type { EveryOption } from "@outlayr/money/installment-draft";
import { numbered, planLayout, sameLayout } from "@outlayr/money/installment-edit";
import type { PlanEditProblem } from "@outlayr/money/installment-edit";
import { roundMoney } from "@outlayr/money/round";
import { toPickerDate } from "@outlayr/money/zoned-calendar";
import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { merchantOf } from "@/components/dashboard/transactions/entry-form-parts";
import { useRefusalText } from "@/components/dashboard/transactions/entry-pane-commit";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { FieldError } from "@/components/ui/field";
import { entryEdit } from "@/lib/bulk-writes";
import type { EditRefusal } from "@/lib/bulk-writes";
import { startOfDay } from "@/lib/dashboard-series-ledger";
import { track } from "@/lib/launch-analytics";
import { money as amountText } from "@/lib/ledger";
import { recordBooks, tagBooks, useTagBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { editPlan, planOfPurchase, zoneOfLedger } from "@/lib/plan-edits";
import { entryTags } from "@/lib/rule-writes";
import { draftTagRows } from "@/lib/tag-draft";
import type { DraftTag } from "@/lib/tag-draft";

import { useAccountFlows, useLedgerDb } from "./flows";
import {
    InstallmentsControl,
    OTHER_COUNT,
    PRESET_COUNTS,
    PurchaseContext,
    PurchaseFooter,
    PurchaseTiming,
    useCountField,
} from "./purchase-form";
import { PurchaseAmountField } from "./purchase-money";
import { PurchaseSchedule } from "./purchase-schedule";
import { dayKey } from "./purchase-schedule-math";
import { PurchaseShell } from "./purchase-shell";

export interface PurchaseEditValues {
    categoryId: string | null;
    count: number;
    every: EveryOption;
    /** Null while the pending installments keep the dates they have. */
    firstDueKey: string | null;
    name: string;
    tags: readonly DraftTag[];
    total: number | null;
}

interface PurchaseEditFormProps {
    draft?: PurchaseEditValues;
    onClose: () => void;
    onExited?: () => void;
    open?: boolean;
    planId: string;
}

const sum = (list: readonly { amount: number }[]) => list.reduce((all, row) => all + row.amount, 0);

/** What is still owed on each row once `paid` covers them oldest first. */
function leftAfterPaying<Row extends { amount: number }>(list: readonly Row[], paid: number, currency: string): Row[] {
    let left = paid;
    return list.flatMap((row) => {
        const used = Math.min(left, row.amount);
        left -= used;
        const amount = roundMoney(row.amount - used, decimalsFor(currency));
        return amount > 0 ? [{ ...row, amount }] : [];
    });
}

function usePlanProblemText(currency: string) {
    const { edit } = useIntlayer("dashboard-purchase");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const date = useDateFormat();
    return (problem: PlanEditProblem) => {
        switch (problem.kind) {
            case "all-paid": {
                return edit.allPaid.value;
            }
            case "count-below-paid": {
                return edit.countBelowPaid({ count: String(problem.minimum) }).value;
            }
            case "due-before-paid": {
                const day = dayKey(toPickerDate(problem.paidUntil, zoneOfLedger(ledger)));
                return edit.dueBeforePaid({ date: date.day(day) }).value;
            }
            case "price-below-paid": {
                return edit.priceBelowPaid({ amount: money(problem.minimum, currency) }).value;
            }
            default: {
                return edit.nothingLeft.value;
            }
        }
    };
}

/** The purchase form over a saved one: what is paid stays, and the rest of the plan is laid out again. */
export function PurchaseEditForm({ planId, ...props }: PurchaseEditFormProps) {
    const { ledger } = useDashboard();
    const plan = ledger.books.installmentPlans.find((row) => row.localId === planId && row.deletedAt === null);
    const purchase = ledger.books.transactions.find(
        (row) => row.localId === plan?.transactionId && row.deletedAt === null
    );
    const entry = purchase ? planOfPurchase(ledger, purchase.localId, ledger.now) : null;
    return purchase && entry ? <LoadedForm {...props} entry={entry} planId={planId} purchase={purchase} /> : null;
}

function LoadedForm({
    draft,
    entry,
    onClose,
    onExited,
    open = true,
    planId,
    purchase: saved,
}: PurchaseEditFormProps & {
    entry: NonNullable<ReturnType<typeof planOfPurchase>>;
    purchase: ReturnType<typeof useDashboard>["ledger"]["books"]["transactions"][number];
}) {
    const { ledger } = useDashboard();
    const { flows, purchase } = useIntlayer("dashboard-accounts");
    const { amountIncomplete, edit, numberOfInstallments } = useIntlayer("dashboard-purchase");
    const { form } = useIntlayer("dashboard-transactions");
    const committer = useLedgerCommitter();
    const { reopen } = useAccountFlows();
    const db = useLedgerDb();
    const books = useTagBooks();
    const refusalText = useRefusalText();
    const id = useId();
    const { rows } = entry.standing;
    const { currency } = entry.account;
    // The price stays in the purchase's own currency; the installments are in the account's.
    const priceCurrency = saved.currency ?? currency;
    const problemText = usePlanProblemText(currency);
    const [opened] = useState(() => planLayout(rows, zoneOfLedger(ledger)));
    const [start] = useState(
        (): PurchaseEditValues =>
            draft ?? {
                categoryId: saved.categoryId,
                count: opened.count,
                every: opened.every,
                firstDueKey: null,
                name: saved.note,
                tags: entryTags(books, saved.localId).map((tag) => ({ localId: tag.localId, name: tag.name })),
                total: saved.amount,
            }
    );
    const [name, setName] = useState(start.name);
    const [categoryId, setCategoryId] = useState(start.categoryId);
    const [tags, setTags] = useState(start.tags);
    const [total, setTotal] = useState(start.total);
    const countField = useCountField(start.count);
    const [other, setOther] = useState(!PRESET_COUNTS.some((value) => value === start.count));
    const [every, setEvery] = useState(start.every);
    const [firstDueKey, setFirstDueKey] = useState(start.firstDueKey);
    const [refusal, setRefusal] = useState<EditRefusal | null>(null);
    const priceDraft = useAmountDraft();

    const layout = {
        count: countField.value,
        every,
        firstDue: firstDueKey === null ? null : new Date(startOfDay(ledger, firstDueKey)),
    };
    const relaid = total !== saved.amount || !sameLayout(opened, layout);
    const changed = total === null || total <= 0 ? null : editPlan(ledger, entry, saved, { amount: total, layout });
    const edited = relaid ? changed : { rows: rows.map(({ row }) => row) };
    const problem = edited !== null && "problem" in edited ? edited.problem : null;
    const paidIds = new Set(
        rows.filter(({ row, status }) => row.sequence === 0 || status === "paid").map(({ row }) => row.id)
    );
    // The schedule draws device days, so each due day moves onto that calendar first.
    const schedule =
        edited === null || "problem" in edited
            ? null
            : numbered(edited.rows).map((row) => ({
                  ...row,
                  dueDate: toPickerDate(row.dueDate, zoneOfLedger(ledger)),
              }));
    const paid = schedule?.filter((row) => paidIds.has(row.id)) ?? [];
    const pending = schedule?.filter((row) => !paidIds.has(row.id)) ?? [];
    // What a part payment covers past the late fees comes off the next rows, as the plan's own page counts it.
    const partly = rows
        .filter(({ row }) => !paidIds.has(row.id))
        .reduce((all, { covered, row }) => all + Math.max(covered - row.fee, 0), 0);
    const ahead = leftAfterPaying(pending, partly, currency);
    const next = rows.find(({ row }) => !paidIds.has(row.id))?.row.dueDate ?? null;
    const nextKey = next === null ? null : dayKey(toPickerDate(next, zoneOfLedger(ledger)));
    const [firstAhead] = pending;
    const shownDue = firstDueKey ?? (firstAhead ? dayKey(firstAhead.dueDate) : nextKey) ?? ledger.today;
    const totalMissing = total === null || total <= 0;

    const save = () => {
        countField.commit();
        if (priceDraft.pending || total === null || schedule === null) {
            return;
        }
        const current = committer.current();
        const at = Date.now();
        const change = entryEdit(
            current,
            recordBooks(db),
            saved.localId,
            () => ({ amountText: amountText(total, priceCurrency), categoryId, note: name.trim() }),
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value,
            at,
            relaid ? layout : undefined
        );
        if ("refusal" in change) {
            setRefusal(change.refusal);
            return;
        }
        const links = draftTagRows(tagBooks(db), saved.localId, tags, at);
        void committer.commit([...change.rows, ...links], { failed: purchase.saveFailed.value }).then((kept) => {
            if (kept) {
                track({ event: "installment_plan_saved", properties: { mode: "edit", source: "form" } });
                return;
            }
            reopen({
                draft: { categoryId, count: countField.value, every, firstDueKey, name, tags, total },
                kind: "editPurchase",
                planId,
            });
        });
        onClose();
    };

    return (
        <PurchaseShell
            footer={
                <PurchaseFooter
                    cancelLabel={flows.cancel}
                    disabled={priceDraft.pending || schedule === null}
                    formId={id}
                    onCancel={onClose}
                    saveLabel={purchase.save}
                />
            }
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={edit.title}
        >
            <form
                className="flex min-w-0 flex-col gap-4 max-sm:gap-3"
                id={id}
                noValidate
                onChange={() => setRefusal(null)}
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                <PurchaseAmountField
                    amount={total}
                    currency={priceCurrency}
                    error={totalMissing && !priceDraft.pending ? purchase.totalRequired : undefined}
                    hero
                    invalid={totalMissing && !priceDraft.pending}
                    label={purchase.total}
                    onAmount={setTotal}
                    onDraft={priceDraft.report}
                    requiredMessage={amountIncomplete}
                />
                <PurchaseContext
                    account={
                        <span className="text-app-body text-app-ink h-app-control flex min-w-0 items-center font-medium">
                            <span className="truncate">{ledger.accounts.get(entry.plan.accountId)?.name}</span>
                        </span>
                    }
                    categoryId={categoryId}
                    id={id}
                    name={name}
                    nameInvalid={false}
                    onCategory={setCategoryId}
                    onName={setName}
                    onTags={setTags}
                    tags={tags}
                />
                <InstallmentsControl
                    draft={countField.draft}
                    label={purchase.count}
                    onBlur={countField.commit}
                    onChangeDraft={countField.setDraft}
                    onOther={() => setOther(true)}
                    onPreset={(value) => {
                        countField.preset(value);
                        setOther(false);
                    }}
                    other={other}
                    otherLabel={purchase.other}
                    otherValue={OTHER_COUNT}
                    prompt={numberOfInstallments}
                    value={countField.value}
                />
                <PurchaseTiming
                    dueLabel={edit.nextDue}
                    every={every}
                    firstDue={shownDue}
                    id={id}
                    onEvery={(picked) => {
                        setEvery(picked);
                        // A new cadence only moves the pending dates when it has a day to start from.
                        setFirstDueKey((last) => last ?? nextKey);
                    }}
                    onFirstDue={setFirstDueKey}
                />
                {problem ? <FieldError>{problemText(problem)}</FieldError> : null}
                {refusal ? <FieldError>{refusalText(refusal)}</FieldError> : null}
                {schedule && !priceDraft.pending ? (
                    <PurchaseSchedule
                        count={countField.value}
                        currency={currency}
                        empty={false}
                        paidLabel={edit.paid.value}
                        placeholderDays={[]}
                        plan={{
                            ahead,
                            paidBefore: paid.filter((row) => row.sequence > 0).length,
                            paidNow: sum(paid) + partly,
                            schedule,
                            total: sum(schedule),
                        }}
                        price={sum(schedule)}
                    />
                ) : null}
            </form>
        </PurchaseShell>
    );
}
