import { newInstallmentDraft } from "@outlayr/money/installment-draft";
import type { InstallmentDraft } from "@outlayr/money/installment-draft";
import { numbered, planLayout, sameLayout } from "@outlayr/money/installment-edit";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRef, useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { getCategoryById } from "@/data/categories-core";
import type { PlanWithStanding, PurchaseRow } from "@/data/installments-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { splitsForQuery } from "@/data/splits-core";
import { tagIdsForQuery } from "@/data/tags-core";
import { planProblemText, previewEdit } from "@/domain/installment-edit";
import { formatAmount, minorUnitsFor } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { voidAppFlowCommand } from "@/state/entry-commands";
import type { TagPicks } from "@/state/entry-commit";
import { editOrder } from "@/state/installment-orders";
import { useAtomCommand } from "@/state/use-atom-command";

import { NewPurchasePlan } from "./new-purchase-plan";
import { PurchaseToolbar } from "./new-purchase-toolbar";
import { PurchaseTotal } from "./new-purchase-total";
import { useInstallmentEntry } from "./use-order";

interface EditInstallmentPurchaseProps {
    onDirtyChange: (dirty: boolean) => void;
    onDone: () => void;
    planId: string;
}

/** The new purchase sheet over a saved one: its payments stay, and only what is pending is laid out again. */
export function EditInstallmentPurchase({ planId, ...props }: EditInstallmentPurchaseProps) {
    const db = useDatabase();
    const { entry } = useInstallmentEntry(planId);
    const account = useAccounts(db).find((row) => row.id === entry?.plan.accountId);
    return entry === null || entry.purchase === null || account === undefined ? null : (
        <EditLoaded account={account} entry={entry} purchase={entry.purchase} {...props} />
    );
}

function EditLoaded({
    account,
    entry,
    onDirtyChange,
    onDone,
    purchase,
}: Omit<EditInstallmentPurchaseProps, "planId"> & {
    account: Account;
    entry: PlanWithStanding;
    purchase: PurchaseRow;
}) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const { language } = useLanguage();
    const runFlow = useAtomCommand(voidAppFlowCommand);
    const { plan, standing } = entry;
    // The price stays in the purchase's own currency; the installments are in the account's.
    const currency = purchase.currency ?? plan.currency;
    const [amountText, setAmountText] = useState(() => numberToNumpad(purchase.amount, minorUnitsFor(currency)));
    const [opened] = useState(() => planLayout(standing.rows, zone));
    const [draft, setDraft] = useState<InstallmentDraft>(() => ({ ...newInstallmentDraft(null), ...opened }));
    const [category, setCategory] = useState(() =>
        purchase.categoryId === null ? null : getCategoryById(db, purchase.categoryId)
    );
    const [name, setName] = useState(purchase.note);
    const [tags, setTags] = useState<TagPicks>(() => ({
        pendingNames: [],
        tagIds: tagIdsForQuery(db, purchase.id)
            .all()
            .map((row) => row.tagId),
    }));
    const [editingPrice, setEditingPrice] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [touched, setTouched] = useState(false);
    const [contentHeight, setContentHeight] = useState<number | null>(null);
    // Set before React re-renders, so two taps inside one commit cannot both save.
    const placing = useRef(false);

    useMirror([touched], () => {
        onDirtyChange(touched);
    });

    const change = () => {
        setTouched(true);
        setProblem(null);
    };

    const total = numpadToNumber(amountText);
    const layout = { count: draft.count, every: draft.every, firstDue: draft.firstDue };
    const relaid = total !== purchase.amount || !sameLayout(opened, layout);
    const preview = relaid
        ? previewEdit(entry, total, zone, layout)
        : { schedule: numbered(standing.rows.map(({ row }) => row)) };
    const refused = "problem" in preview;
    const reason = refused ? planProblemText(t, preview.problem, { currency: plan.currency, language, zone }) : null;
    const paidRows = standing.rows.filter(({ row, status }) => row.sequence === 0 || status === "paid");
    const cuotas = standing.rows.filter(({ row }) => row.sequence > 0);

    const closePrice = () => {
        if (total > 0) {
            setEditingPrice(false);
        }
    };

    const save = () => {
        if (refused || saving || placing.current) {
            return;
        }
        const isSplit = splitsForQuery(db, purchase.id).all().length > 1;
        if (isSplit && total !== purchase.amount) {
            setProblem(t("transaction.split.unbalanced"));
            return;
        }
        setProblem(null);
        placing.current = true;
        setSaving(true);
        const flow = editOrder(db, purchase.id, {
            amount: total,
            categoryId: category?.id ?? null,
            name: name.trim(),
            plan: relaid ? layout : undefined,
            tags,
        }).pipe(
            Effect.tapCause((cause) => Effect.logError("Failed to change the installment purchase", cause)),
            Effect.catch(() => Effect.succeed(null))
        );
        void runFlow(flow).then((result) => {
            if (AsyncResult.isSuccess(result) && result.value !== null) {
                onDone();
                return;
            }
            placing.current = false;
            setSaving(false);
            setProblem(t("installments.failedBody"));
        });
    };

    if (editingPrice) {
        return (
            <>
                <PurchaseToolbar
                    contentHeight={contentHeight}
                    onBack={closePrice}
                    title={t("installments.new.total")}
                />
                <PurchaseTotal
                    currency={currency}
                    forward
                    onChange={(text) => {
                        change();
                        setAmountText(text);
                    }}
                    onContentHeight={setContentHeight}
                    onNext={closePrice}
                    ready={total > 0}
                    value={amountText}
                />
            </>
        );
    }

    return (
        <>
            <PurchaseToolbar contentHeight={contentHeight} title={t("installments.edit")} />
            <NewPurchasePlan
                account={account}
                amount={total}
                category={category}
                db={db}
                draft={draft}
                editing={{
                    earliest: paidRows.at(-1)?.row.dueDate ?? purchase.date,
                    fees: cuotas.flatMap(({ row }, index) =>
                        row.fee > 0 ? [{ amount: row.fee, sequence: index + 1 }] : []
                    ),
                    onPrice: () => setEditingPrice(true),
                    paid: paidRows.filter(({ row }) => row.sequence > 0).length,
                    price: formatAmount(total, currency, true, language),
                    problem: reason,
                    schedule: refused ? null : preview.schedule,
                }}
                funding={[]}
                name={name}
                onCategory={(picked) => {
                    change();
                    setCategory(picked);
                }}
                onContentHeight={setContentHeight}
                onDraft={(next) => {
                    change();
                    setDraft(next);
                }}
                onName={(next) => {
                    change();
                    setName(next);
                }}
                onSave={save}
                onTags={(next) => {
                    change();
                    setTags(next);
                }}
                problem={problem}
                purchaseDay={purchase.date}
                saving={saving}
                tags={tags}
            />
        </>
    );
}
