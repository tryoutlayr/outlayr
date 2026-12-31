import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { firstAvailableColor } from "@outlayr/money/category-rules";
import { useEventListener, useOnChange } from "@outlayr/shared/lifecycle";
import { Fragment, lazy, Suspense, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows, useLedgerDb } from "@/components/dashboard/accounts/flows";
import { ChangingMoney } from "@/components/dashboard/changing-money";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { MerchantTile, TransferTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { editableDoc, entryEdit, toCategory } from "@/lib/bulk-writes";
import { categoryPush, newCategory } from "@/lib/category-writes";
import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { liveSplits } from "@/lib/entry-record";
import type { Doc, EntryValues } from "@/lib/entry-writes";
import { recordBooks, useRecordBooks, useTagBooks } from "@/lib/ledger-db";
import type { RecordBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import { entryTags } from "@/lib/rule-writes";
import { cn } from "@/lib/utils";

import { catalogOf } from "../home/catalog";
import { timeOfDay, unbroken, useCategoryName, useDateFormat } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { EntryEmail, TransferEmails } from "./email-parts";
import { merchantOf } from "./entry-form-parts";
import { InstallmentLine, RecurringLine } from "./entry-links";
import { useEntryCommit } from "./entry-pane-commit";
import { AmountEditor, DateEditor, NoteFact } from "./entry-pane-editors";
import { AccountToken, CategoryToken } from "./entry-pane-pickers";
import { PaneFiles, ReceiptSection } from "./entry-pane-receipt";
import { INTERACTIVE, PaneShell, usePaneKeys } from "./entry-pane-shell";
import { tally } from "./model";
import type { QueuePaneProps } from "./review-queue";
import { useRowWrites } from "./row-actions";
import { RuleDialog } from "./rule-dialog-lazy";
import { sentenceParts } from "./sentence";
import { SplitDialog } from "./split-dialog-lazy";
import { TagPicker } from "./tag-picker";
import { TransferImpact } from "./transfer-impact";
import { entryNotices } from "./use-delete";
import { useEmailNames } from "./use-email-questions";
import { useHandler } from "./use-handler";

const ISO_CURRENCY = /^[A-Z]{3,4}$/u;
type EntryRow = Extract<FoldedRow, { income: boolean }>;
const FACT_TRIGGER =
    "text-app-label rounded-app-sm hover:bg-app-hover focus-visible:ring-ring/30 inline-flex min-h-6 min-w-0 max-w-[calc(100%+0.5rem)] items-center gap-1.5 px-1 -mx-1 py-0.5 outline-none focus-visible:ring-3";
const HEADING =
    "text-app-heading text-app-ink rounded-app-sm focus-visible:ring-ring/30 text-start font-semibold wrap-anywhere outline-none focus-visible:ring-3";

const LazyEntryAllFields = lazy(() =>
    import("./entry-all-fields").then((module) => ({ default: module.EntryAllFields }))
);
const LazyTransferAllFields = lazy(() =>
    import("./entry-all-fields").then((module) => ({ default: module.TransferAllFields }))
);

function SavedValue({ children, className, value }: { children: ReactNode; className?: string; value: string }) {
    const [flash, setFlash] = useState(0);
    useOnChange([value], () => {
        setFlash((count) => count + 1);
        return undefined;
    });
    return (
        <span className={cn("inline-flex min-w-0", flash > 0 && "app-tx-saved", className)} key={flash}>
            {children}
        </span>
    );
}

function Sentence({ slots, template }: { slots: readonly (readonly [string, ReactNode])[]; template: string }) {
    return (
        <>
            {sentenceParts(template).map((part, index) => {
                if (part.kind === "text") {
                    return <Fragment key={index}>{part.text}</Fragment>;
                }
                const node = slots.find(([key]) => key === part.slot)?.[1] ?? null;
                return <Fragment key={index}>{node}</Fragment>;
            })}
        </>
    );
}

export interface EntryPaneProps {
    active: boolean;
    author?: string | null;
    categoryRequest?: number;
    editingAll: boolean;
    keys: "inline" | "sheet";
    onClose: () => void;
    onDelete: () => void;
    onEditAllDone: () => void;
    onEditAllFields: () => void;
    onEditMerchant?: (id: string) => void;
    onStep: (by: 1 | -1) => void;
    queue?: QueuePaneProps;
    revision?: number;
    row: FoldedRow;
}

export function EntryPane(props: EntryPaneProps) {
    const { ledger } = useDashboard();
    const { row } = props;
    if ("fromId" in row) {
        const doc = ledger.books.transfers.find((each) => each.localId === row.id && each.deletedAt === null);
        if (!doc) {
            return null;
        }
        if (props.editingAll) {
            return (
                <Suspense fallback={null}>
                    <LazyTransferAllFields
                        active={props.active}
                        doc={doc}
                        keys={props.keys}
                        onClose={props.onClose}
                        onDelete={props.onDelete}
                        onDone={props.onEditAllDone}
                        onStep={props.onStep}
                    />
                </Suspense>
            );
        }
        return (
            <TransferPane
                active={props.active}
                author={props.author}
                keys={props.keys}
                onClose={props.onClose}
                onDelete={props.onDelete}
                onEdit={props.onEditAllFields}
                onStep={props.onStep}
                row={row}
            />
        );
    }
    const doc = editableDoc(ledger.books, row.id);
    if (!doc) {
        return null;
    }
    if (props.editingAll) {
        return (
            <Suspense fallback={null}>
                <LazyEntryAllFields {...props} doc={doc} row={row} />
            </Suspense>
        );
    }
    return <EntryReadPane {...props} doc={doc} row={row} />;
}

function categoryRows(
    current: Ledger,
    records: RecordBooks,
    row: EntryRow,
    name: string,
    feeNoteOf: (current: Ledger, values: EntryValues) => string
) {
    const used = new Set(
        current.books.categories.flatMap((category) =>
            category.deletedAt === null && category.color !== null ? [category.color] : []
        )
    );
    const made = newCategory(
        current.books.categories,
        {
            color: firstAvailableColor(used),
            emoji: null,
            icon: row.income ? "MoneyBag01" : "Tag01",
            income: row.income,
            name,
            parentId: null,
            preset: null,
        },
        crypto.randomUUID(),
        Date.now()
    );
    const edit = entryEdit(current, records, row.id, toCategory(made.localId, row.income), (values) =>
        feeNoteOf(current, values)
    );
    return "refusal" in edit ? null : [categoryPush(made), ...edit.rows];
}

function useReadActions({
    committer,
    db,
    form,
    inline,
    onStep,
    row,
    writes,
}: {
    committer: ReturnType<typeof useLedgerCommitter>;
    db: ReturnType<typeof useLedgerDb>;
    form: ReturnType<typeof useIntlayer<"dashboard-transactions">>["form"];
    inline: ReturnType<typeof useIntlayer<"dashboard-ledger">>["inline"];
    onStep: (by: 1 | -1) => void;
    row: EntryRow;
    writes: ReturnType<typeof useRowWrites>;
}) {
    const createCategory = (name: string) => {
        const current = committer.current();
        const rows = categoryRows(
            current,
            recordBooks(db),
            row,
            name,
            (state, values) => form.feeNote({ merchant: merchantOf(state, values) }).value
        );
        if (rows === null) {
            committer.notify({ failed: true, text: form.saveFailed.value });
            return false;
        }
        committer.commitWithUndo(rows, { failed: form.saveFailed.value, text: inline.categorySaved.value });
        return true;
    };
    const confirm = useHandler(() => {
        if (writes.reviewed([row.id])) {
            onStep(1);
        }
    });
    return { confirm, createCategory };
}

function useConfirmEnter(enabled: boolean, onConfirm: () => void) {
    const confirm = useHandler(onConfirm);
    useEventListener(
        (listener: (event: globalThis.KeyboardEvent) => void) => {
            document.addEventListener("keydown", listener, true);
            return () => document.removeEventListener("keydown", listener, true);
        },
        (event: globalThis.KeyboardEvent) => {
            if (!enabled || event.defaultPrevented || event.key !== "Enter" || event.isComposing) {
                return;
            }
            const { target } = event;
            if (!(target instanceof HTMLElement)) {
                return;
            }
            const inPane = target.closest("[data-entry-pane]") !== null;
            if (!inPane || target.closest(INTERACTIVE) !== null) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            confirm();
        }
    );
}

function EntryFooter({
    currency,
    entryId,
    needsReview,
    onConfirm,
    merchant,
    receiptText,
}: {
    currency: string;
    entryId: string;
    needsReview: boolean;
    onConfirm: () => void;
    merchant: string;
    receiptText: string | null | undefined;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    return (
        <>
            <PaneFiles currency={currency} editable entryId={entryId} merchant={merchant} receiptText={receiptText} />
            {needsReview ? (
                <Button
                    className="text-app-tint hover:bg-app-hover ms-auto bg-transparent"
                    look="panel"
                    onClick={onConfirm}
                    type="button"
                    variant="outline"
                >
                    {detail.confirm}
                    <span aria-hidden>↵</span>
                </Button>
            ) : null}
        </>
    );
}

function QueueFooter({
    busy,
    currency,
    entryId,
    kind,
    merchant,
    onCategorize,
    onPrimary,
    onSkip,
    receiptText,
    stagedCategory,
}: {
    busy: boolean;
    currency: string;
    entryId: string;
    kind: QueuePaneProps["kind"];
    merchant: string;
    onCategorize: (categoryId: string) => void;
    onPrimary: () => void;
    onSkip: () => void;
    receiptText: string | null | undefined;
    stagedCategory: string | null;
}) {
    const primaryDisabled = kind === "uncategorized" && stagedCategory === null;
    const words = useIntlayer("dashboard-review-desk");
    const label = kind === "uncategorized" ? words.setCategoryNext : words.reviewNext;
    const primary = () => {
        if (kind === "uncategorized") {
            if (stagedCategory !== null) {
                onCategorize(stagedCategory);
            }
            return;
        }
        onPrimary();
    };
    return (
        <>
            <span className="max-sm:hidden">
                <PaneFiles
                    currency={currency}
                    editable
                    entryId={entryId}
                    merchant={merchant}
                    receiptText={receiptText}
                />
            </span>
            <span className="ms-auto flex shrink-0 items-center gap-2">
                <Button
                    className="text-app-ink"
                    disabled={busy}
                    look="panel"
                    onClick={onSkip}
                    type="button"
                    variant="ghost"
                >
                    {words.skip}
                </Button>
                <Button
                    aria-busy={busy}
                    disabled={busy || primaryDisabled}
                    look="panel"
                    onClick={primary}
                    type="button"
                >
                    {label}
                    <span aria-hidden>↵</span>
                </Button>
            </span>
        </>
    );
}

function EntryLinks({
    installment,
    installmentId,
    recurring,
    rowId,
}: {
    installment: boolean;
    installmentId: string | null | undefined;
    recurring: boolean;
    rowId: string;
}) {
    if (!recurring && !installment) {
        return null;
    }
    return (
        <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            {recurring ? <RecurringLine id={rowId} /> : null}
            {installment ? <InstallmentLine installmentId={installmentId} rowId={rowId} /> : null}
        </div>
    );
}

function unreviewedOf(row: Extract<FoldedRow, { income: boolean }>, raw: Doc | undefined, now: number) {
    return row.feeFor === null && row.at <= now && raw?.unreviewed === true;
}

function EntrySentenceLine({
    accountNode,
    categoryNode,
    income,
    onSplit,
    split,
    template,
}: {
    accountNode: ReactNode;
    categoryNode: ReactNode;
    income: boolean;
    onSplit: () => void;
    split: boolean;
    template: string;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    const slots = [
        ["category", categoryNode],
        ["account", accountNode],
    ] as const;
    return (
        <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
            <p className="text-app-body text-app-ink min-w-0 flex-1">
                <Sentence slots={slots} template={template} />
            </p>
            {income ? null : (
                <button
                    className="text-app-tint text-app-label rounded-app-sm focus-visible:ring-ring/30 font-medium outline-none hover:underline focus-visible:ring-3"
                    onClick={onSplit}
                    type="button"
                >
                    {split ? detail.editSplit : detail.splitExpense}
                </button>
            )}
        </div>
    );
}

function categoryViewOf({
    chooseCategory,
    categoryName,
    fallbackCategory,
    ledger,
    queueUncategorized,
    row,
    stagedCategory,
    uncategorized,
}: {
    categoryName: (category: { id: string; name: string }) => string;
    chooseCategory: string;
    fallbackCategory: string;
    ledger: Ledger;
    queueUncategorized: boolean;
    row: EntryRow;
    stagedCategory: string | null;
    uncategorized: boolean;
}) {
    if (!queueUncategorized) {
        return {
            autoOpen: false,
            current: row.categoryId ?? (uncategorized ? null : row.topId),
            label: fallbackCategory,
            uncategorized,
            wide: false,
        };
    }
    if (stagedCategory === null) {
        return { autoOpen: true, current: null, label: chooseCategory, uncategorized: true, wide: true };
    }
    const staged = ledger.books.categories.find((each) => each.localId === stagedCategory);
    return {
        autoOpen: true,
        current: stagedCategory,
        label: staged ? categoryName({ id: staged.localId, name: staged.name ?? "" }) : "",
        uncategorized: false,
        wide: true,
    };
}

function queuePrimaryOf(queue: QueuePaneProps, stagedCategory: string | null) {
    if (queue.busy) {
        return;
    }
    if (queue.kind === "uncategorized") {
        if (stagedCategory !== null) {
            queue.onCategorize(stagedCategory);
        }
        return;
    }
    queue.onPrimary();
}

function useQueuePane({
    categoryName,
    chooseCategory,
    confirm,
    createCategoryEntry,
    fallbackCategory,
    ledger,
    needsReview,
    queue,
    row,
    uncategorized,
    writes,
}: {
    categoryName: (category: { id: string; name: string }) => string;
    chooseCategory: string;
    confirm: () => void;
    createCategoryEntry: (name: string) => boolean;
    fallbackCategory: string;
    ledger: Ledger;
    needsReview: boolean;
    queue: QueuePaneProps | undefined;
    row: EntryRow;
    uncategorized: boolean;
    writes: ReturnType<typeof useRowWrites>;
}) {
    const [stagedCategory, setStagedCategory] = useState<string | null>(null);
    const queueUncategorized = queue?.kind === "uncategorized";
    const category = categoryViewOf({
        categoryName,
        chooseCategory,
        fallbackCategory,
        ledger,
        queueUncategorized: queueUncategorized === true,
        row,
        stagedCategory,
        uncategorized,
    });
    const createCategory = (name: string) => {
        if (createCategoryEntry(name)) {
            queue?.onCategoryCreated();
        }
    };
    const pickCategory = (categoryId: string) => {
        if (queueUncategorized === true) {
            setStagedCategory(categoryId);
            return;
        }
        writes.categorize(row, categoryId);
    };
    let confirmEnabled = needsReview;
    let confirmAction = confirm;
    if (queue !== undefined) {
        confirmEnabled = !queue.busy && (queue.kind !== "uncategorized" || stagedCategory !== null);
        confirmAction = () => {
            queuePrimaryOf(queue, stagedCategory);
        };
    }
    return {
        category,
        confirmAction,
        confirmEnabled,
        createCategory,
        pickCategory,
        queueUncategorized: queueUncategorized === true,
        stagedCategory,
    };
}

function EntryPaneFoot({
    currency,
    entryId,
    merchant,
    needsReview,
    onConfirm,
    queue,
    receiptText,
    stagedCategory,
}: {
    currency: string;
    entryId: string;
    merchant: string;
    needsReview: boolean;
    onConfirm: () => void;
    queue: QueuePaneProps | undefined;
    receiptText: string | null | undefined;
    stagedCategory: string | null;
}) {
    if (queue === undefined) {
        return (
            <EntryFooter
                currency={currency}
                entryId={entryId}
                merchant={merchant}
                needsReview={needsReview}
                onConfirm={onConfirm}
                receiptText={receiptText}
            />
        );
    }
    return (
        <QueueFooter
            busy={queue.busy}
            currency={currency}
            entryId={entryId}
            kind={queue.kind}
            merchant={merchant}
            onCategorize={queue.onCategorize}
            onPrimary={queue.onPrimary}
            onSkip={queue.onSkip}
            receiptText={receiptText}
            stagedCategory={stagedCategory}
        />
    );
}

function EntryReadPane({
    active,
    author,
    categoryRequest,
    doc: entryDoc,
    keys,
    onClose,
    onDelete,
    onEditMerchant,
    onStep,
    queue,
    row,
}: Omit<EntryPaneProps, "row"> & { doc: Doc; row: EntryRow }) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter(entryNotices);
    const { open } = useAccountFlows();
    const writes = useRowWrites();
    const records = useRecordBooks();
    const tagBooks = useTagBooks();
    const categoryName = useCategoryName();
    const date = useDateFormat();
    const { clockTime } = useDisplayFormat();
    const { detail, form, record } = useIntlayer("dashboard-transactions");
    const { inline } = useIntlayer("dashboard-ledger");
    const { bulk: bulkWords } = useIntlayer("dashboard-ledger");
    const home = useIntlayer("dashboard-home");
    const commit = useEntryCommit(row.id);
    const categoryTrigger = useRef<HTMLButtonElement>(null);
    const [ruling, setRuling] = useState(false);
    const [splitOpen, setSplitOpen] = useState(false);
    const raw = catalogOf(ledger).transaction(row.id);
    const openCategory = useHandler(() => {
        categoryTrigger.current?.click();
    });
    useOnChange([categoryRequest], () => {
        openCategory();
        return undefined;
    });
    usePaneKeys({ active, mode: keys, onCategory: openCategory, onClose, onDelete, onStep });
    const emailName = useEmailNames();
    const top = ledger.categories.get(row.topId);
    const parts = liveSplits(records, row.id);
    const split = parts.length > 1;
    const uncategorized = !top || row.topId === UNCATEGORIZED_ID;
    let fallbackCategory: string = home.uncategorized.value;
    if (split) {
        fallbackCategory = detail.splitCategories({ count: String(parts.length) }).value;
    } else if (top) {
        fallbackCategory = categoryName(top);
    }

    const account = ledger.books.accounts.find((each) => each.localId === row.accountId);
    const accountLabel = account?.name ?? (row.accountId === null ? form.none.value : "");
    const emailed = emailName(row, fallbackCategory);
    const merchantName = emailed || fallbackCategory;
    const when = `${date.full(row.day)} · ${unbroken(clockTime(timeOfDay(row.at, ledger.offsetAt(row.at))))}`;
    const docCurrency = entryDoc.currency ?? raw?.currency ?? ledger.currency;
    const foreign = docCurrency !== ledger.currency && ISO_CURRENCY.test(docCurrency) ? docCurrency : null;
    const foreignAmount = raw?.amount ?? entryDoc.amount;
    const details = raw?.details ?? "";
    const tags = entryTags(tagBooks, row.id);
    const needsReview = unreviewedOf(row, raw, ledger.now);
    const merchantEdit = row.feeFor === null && onEditMerchant ? () => onEditMerchant(row.id) : undefined;
    const figure = figureOf(ledger, row);
    const installment =
        raw?.installmentId != null ||
        ledger.books.installmentPlans.some((plan) => plan.deletedAt === null && plan.transactionId === row.id);
    const tagLabel = tags.length > 0 ? tags.map((tag) => tag.name).join(", ") : bulkWords.addTag.value;
    const { confirm, createCategory: createCategoryEntry } = useReadActions({
        committer,
        db,
        form,
        inline,
        onStep,
        row,
        writes,
    });
    const { category, confirmAction, confirmEnabled, createCategory, pickCategory, stagedCategory } = useQueuePane({
        categoryName,
        chooseCategory: record.chooseCategory.value,
        confirm,
        createCategoryEntry,
        fallbackCategory,
        ledger,
        needsReview,
        queue,
        row,
        uncategorized,
        writes,
    });
    const categoryLabel = category.label;
    useConfirmEnter(confirmEnabled, confirmAction);
    const sentenceTemplate = row.income ? detail.incomeSentence.value : detail.expenseSentence.value;
    const categoryNode = (
        <SavedValue value={categoryLabel}>
            <CategoryToken
                autoOpen={category.autoOpen}
                current={category.current}
                income={row.income}
                label={categoryLabel}
                onCreate={createCategory}
                onPick={pickCategory}
                triggerRef={categoryTrigger}
                uncategorized={category.uncategorized}
                wide={category.wide}
            />
        </SavedValue>
    );
    const accountNode = (
        <SavedValue value={accountLabel}>
            <AccountToken
                accountId={row.accountId}
                label={accountLabel}
                onCreateAccount={() => open({ kind: "create", type: "bank" })}
                onPick={(accountId) => {
                    commit(() => ({ accountId }), inline.accountSaved.value);
                }}
            />
        </SavedValue>
    );
    return (
        <>
            <PaneShell
                foot={
                    <EntryPaneFoot
                        currency={docCurrency}
                        entryId={row.id}
                        merchant={merchantName}
                        needsReview={needsReview}
                        onConfirm={confirm}
                        queue={queue}
                        receiptText={raw?.receipt}
                        stagedCategory={stagedCategory}
                    />
                }
                tabIndex={-1}
            >
                <EntryHeader
                    commit={commit}
                    currency={figure.shown.currency}
                    doc={entryDoc}
                    foreign={row.unvalued ? null : foreign}
                    foreignAmount={foreignAmount}
                    imageUrl={photoSrc(raw?.imageKey)}
                    income={row.income}
                    merchantName={merchantName}
                    onEditMerchant={merchantEdit}
                    signed={row.income ? figure.shown.amount : -figure.shown.amount}
                    when={when}
                />
                <EntrySentenceLine
                    accountNode={accountNode}
                    categoryNode={categoryNode}
                    income={row.income}
                    onSplit={() => setSplitOpen(true)}
                    split={split}
                    template={sentenceTemplate}
                />
                <EntryFacts
                    author={author}
                    commit={commit}
                    details={details}
                    needsReview={needsReview}
                    rowId={row.id}
                    tagLabel={tagLabel}
                />
                {split ? <SplitSummary currency={docCurrency} income={row.income} parts={parts} /> : null}
                <EntryLinks
                    installment={installment}
                    installmentId={raw?.installmentId}
                    recurring={(raw?.recurringType ?? 0) > 0}
                    rowId={row.id}
                />
                <EntryEmail entryId={row.id} />
                <ReceiptSection
                    amount={entryDoc.amount}
                    currency={docCurrency}
                    editable
                    entryId={row.id}
                    merchant={merchantName}
                    receiptText={raw?.receipt}
                />
                <RuleLine
                    categoryLabel={categoryLabel}
                    merchantName={merchantName}
                    nameless={emailed !== row.note.trim()}
                    onOpen={() => setRuling(true)}
                />
            </PaneShell>
            {ruling ? (
                <RuleDialog onCreated={() => setRuling(false)} onOpenChange={setRuling} open picked={[row]} />
            ) : null}
            {splitOpen ? (
                <SplitDialog
                    entry={{ ...entryDoc, currency: docCurrency }}
                    onClose={() => setSplitOpen(false)}
                    parts={parts}
                />
            ) : null}
        </>
    );
}

function EntryHeader({
    commit,
    currency,
    doc,
    foreign,
    foreignAmount,
    imageUrl,
    income,
    merchantName,
    onEditMerchant,
    signed,
    when,
}: {
    commit: ReturnType<typeof useEntryCommit>;
    currency: string;
    doc: Doc;
    foreign: string | null;
    foreignAmount: number;
    imageUrl: string | undefined;
    income: boolean;
    merchantName: string;
    onEditMerchant: (() => void) | undefined;
    signed: number;
    when: string;
}) {
    const { money } = useDisplayFormat();
    return (
        <div className="flex items-start gap-3">
            <MerchantTile imageUrl={imageUrl} name={merchantName} size="xl" />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                {onEditMerchant ? (
                    <button className={HEADING} onClick={onEditMerchant} type="button">
                        {merchantName}
                    </button>
                ) : (
                    <h2 className="text-app-heading text-app-ink font-semibold wrap-anywhere">{merchantName}</h2>
                )}
                <DateEditor commit={commit} doc={doc}>
                    <SavedValue value={when}>
                        <span className="text-app-label text-muted-foreground group-data-popup-open:text-app-tint text-start font-mono tabular-nums">
                            {when}
                        </span>
                    </SavedValue>
                </DateEditor>
            </div>
            <AmountEditor commit={commit} doc={doc}>
                <span className="flex shrink-0 flex-col items-end gap-y-0.5">
                    <span
                        className={cn(
                            "group-data-popup-open:text-app-tint text-app-figure sm:text-app-display font-mono font-semibold tracking-tight whitespace-nowrap tabular-nums",
                            income ? "text-app-income" : "text-app-ink"
                        )}
                    >
                        <ChangingMoney
                            align="end"
                            currency={currency}
                            sign={income ? "always" : "auto"}
                            value={signed}
                        />
                    </span>
                    {foreign === null ? null : (
                        <SavedValue value={`${foreign}:${foreignAmount}`}>
                            <span className="text-app-caption text-muted-foreground group-data-popup-open:text-app-tint font-mono tabular-nums">
                                {money(foreignAmount, foreign)}
                            </span>
                        </SavedValue>
                    )}
                </span>
            </AmountEditor>
        </div>
    );
}

function EntryFacts({
    author,
    commit,
    details,
    needsReview,
    rowId,
    tagLabel,
}: {
    author?: string | null;
    commit: ReturnType<typeof useEntryCommit>;
    details: string;
    needsReview: boolean;
    rowId: string;
    tagLabel: string;
}) {
    const { form } = useIntlayer("dashboard-transactions");
    const { columns, review } = useIntlayer("dashboard-ledger");
    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <NoteFact commit={commit} details={details} label={form.note.value} placeholder={form.noteAdd.value} />
            <TagPicker
                editable
                entryId={rowId}
                showTags={false}
                trigger={
                    <span className="inline-flex max-w-full shrink-0 items-center gap-1.5">
                        <HugeiconsIcon
                            aria-hidden
                            className="text-muted-foreground shrink-0"
                            icon={Tag01Icon}
                            size={15}
                        />
                        <SavedValue
                            className="text-muted-foreground hover:text-app-ink max-w-full truncate text-start"
                            value={tagLabel}
                        >
                            {tagLabel}
                        </SavedValue>
                    </span>
                }
                triggerClassName={`${FACT_TRIGGER} shrink-0`}
                triggerLabel={columns.tags.value}
            />
            <span className="grow" />
            {needsReview ? <span className="text-app-warn text-app-caption font-medium">{review.dot}</span> : null}
            {author ? <Author author={author} /> : null}
        </div>
    );
}

function RuleLine({
    categoryLabel,
    merchantName,
    nameless,
    onOpen,
}: {
    categoryLabel: string;
    merchantName: string;
    /** The name on screen stands in for a missing one, so no rule could match it. */
    nameless: boolean;
    onOpen: () => void;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    const { bulk } = useIntlayer("dashboard-transactions");
    if (nameless) {
        return null;
    }
    const slots = [
        ["merchant", <span key="merchant">{merchantName}</span>],
        [
            "category",
            <span className="decoration-app-ghost underline underline-offset-4" key="category">
                {categoryLabel}
            </span>,
        ],
    ] as const;
    return (
        <div className="border-border text-app-label mt-5 flex flex-wrap items-center gap-x-2 gap-y-2 border-t py-4">
            <span className="min-w-0">
                <Sentence slots={slots} template={detail.ruleSuggestion.value} />
            </span>
            <span className="grow" />
            <button
                className="text-app-tint rounded-app-sm focus-visible:ring-ring/30 font-medium outline-none hover:underline focus-visible:ring-3"
                onClick={onOpen}
                type="button"
            >
                {bulk.createRule}
            </button>
        </div>
    );
}

function Author({ author }: { author: string }) {
    const { detail } = useIntlayer("dashboard-transactions");
    const { locale } = useLocale();
    const words = author.trim().split(/\s+/u).filter(Boolean);
    const initials = [words[0], words.length > 1 ? words.at(-1) : undefined]
        .map((word) => [...(word ?? "")][0] ?? "")
        .join("")
        .toLocaleUpperCase(locale);
    return (
        <span className="text-muted-foreground text-app-caption inline-flex min-w-0 items-center gap-1.5">
            <span
                aria-hidden
                className="bg-app-fill text-app-ink text-app-micro inline-grid size-6 shrink-0 place-items-center rounded-full font-medium"
            >
                {initials}
            </span>
            <span className="truncate">{detail.addedBy({ name: author }).value}</span>
        </span>
    );
}

function SplitSummary({
    currency,
    income,
    parts,
}: {
    currency: string;
    income: boolean;
    parts: ReturnType<typeof liveSplits>;
}) {
    const { ledger } = useDashboard();
    const { form } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const categoryName = useCategoryName();
    const total = parts.reduce((sum, part) => sum + part.amount, 0);
    return (
        <div className="border-border mt-4 border-t">
            <ul className="flex flex-col">
                {parts.map((part) => {
                    const category = ledger.books.categories.find((each) => each.localId === part.categoryId);
                    return (
                        <li className="text-app-label flex min-h-8 items-center gap-2" key={part.localId}>
                            <span
                                aria-hidden
                                className="rounded-app-xs size-2 shrink-0"
                                style={{ backgroundColor: category?.color ?? undefined }}
                            />
                            <span className="min-w-0 flex-1 truncate">
                                {category ? categoryName({ id: category.localId, name: category.name ?? "" }) : ""}
                            </span>
                            <span className="font-mono font-medium tabular-nums">
                                {money(income ? part.amount : -part.amount, currency)}
                            </span>
                        </li>
                    );
                })}
            </ul>
            <div className="text-app-label border-border mt-1 flex min-h-9 items-center justify-between gap-3 border-t font-medium">
                <span>{form.total}</span>
                <span className="font-mono tabular-nums">{money(income ? total : -total, currency)}</span>
            </div>
        </div>
    );
}

function TransferPane({
    active,
    author,
    keys,
    onClose,
    onDelete,
    onEdit,
    onStep,
    row,
}: {
    active: boolean;
    author?: string | null;
    keys: "inline" | "sheet";
    onClose: () => void;
    onDelete: () => void;
    onEdit: () => void;
    onStep: (by: 1 | -1) => void;
    row: Extract<FoldedRow, { fromId: string }>;
}) {
    usePaneKeys({ active, mode: keys, onCategory: undefined, onClose, onDelete, onStep });
    const { ledger } = useDashboard();
    const tagBooks = useTagBooks();
    const catalog = catalogOf(ledger);
    const { detail } = useIntlayer("dashboard-transactions");
    const { bulk: bulkWords, columns } = useIntlayer("dashboard-ledger");
    const date = useDateFormat();
    const { money, clockTime } = useDisplayFormat();
    const fromLook = catalog.account(row.fromId);
    const toLook = catalog.account(row.toId);
    const fromName = ledger.accounts.get(row.fromId)?.name ?? "";
    const toName = ledger.accounts.get(row.toId)?.name ?? "";
    const doc = ledger.books.transfers.find((each) => each.localId === row.id);
    const when = `${date.full(row.day)} · ${unbroken(clockTime(timeOfDay(row.at, ledger.offsetAt(row.at))))}`;
    const fees = tally(ledger, [row]).out;
    const pair = row.sent > 0 && row.arrivedCurrency !== row.sentCurrency ? row.arrived / row.sent : null;
    const note = doc?.note?.trim() ?? "";
    const tags = entryTags(tagBooks, row.id);
    const tagLabel = tags.length > 0 ? tags.map((tag) => tag.name).join(", ") : bulkWords.addTag.value;
    return (
        <PaneShell
            foot={
                <span className="ms-auto">
                    <Button look="panel" onClick={onEdit} type="button" variant="outline">
                        {detail.editTransfer}
                    </Button>
                </span>
            }
            tabIndex={-1}
        >
            <div className="flex items-start gap-3">
                <TransferTile from={fromLook} to={toLook} />
                <div className="min-w-0 flex-1">
                    <button className={HEADING} onClick={onEdit} type="button">
                        {fromName} → {toName}
                    </button>
                    <div className="text-app-label text-muted-foreground font-mono tabular-nums">{when}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-y-0.5 text-end">
                    <span className="text-app-figure sm:text-app-display text-app-ink font-mono font-semibold tracking-tight whitespace-nowrap tabular-nums">
                        <ChangingMoney align="end" currency={row.sentCurrency} value={row.sent} />
                    </span>
                    {row.arrivedCurrency === row.sentCurrency ? null : (
                        <span className="text-app-caption text-muted-foreground font-mono tabular-nums">
                            {money(row.arrived, row.arrivedCurrency)}
                        </span>
                    )}
                </div>
            </div>
            <TransferFacts
                author={author}
                note={note}
                onEdit={onEdit}
                rowId={row.id}
                tagLabel={tagLabel}
                triggerLabel={columns.tags.value}
            />
            <div className="mt-5 flex flex-col">
                <TransferRow
                    label={`${detail.sent.value} · ${fromName}`}
                    value={money(-row.sent, row.sentCurrency, "always")}
                />
                {row.fees.map((fee) => {
                    const name = fee.accountId === null ? null : ledger.accounts.get(fee.accountId)?.name;
                    return (
                        <TransferRow
                            key={fee.id}
                            label={name ? `${detail.fee.value} · ${name}` : detail.fee.value}
                            value={money(-fee.amount, ledger.currency, "always")}
                        />
                    );
                })}
                <TransferRow
                    label={`${detail.received.value} · ${toName}`}
                    value={money(row.arrived, row.arrivedCurrency, "always")}
                />
            </div>
            <TransferEmails transferId={row.id} />
            <TransferImpact currency={ledger.currency} fee={fees} />
            {pair === null ? null : (
                <div className="text-app-label border-border flex min-h-9 items-center justify-between gap-3 border-t">
                    <span className="text-muted-foreground">{detail.rate}</span>
                    <span className="font-mono tabular-nums">
                        {detail.perUnit({ currency: row.sentCurrency, rate: money(pair, row.arrivedCurrency) }).value}
                    </span>
                </div>
            )}
        </PaneShell>
    );
}

function TransferFacts({
    author,
    note,
    onEdit,
    rowId,
    tagLabel,
    triggerLabel,
}: {
    author?: string | null;
    note: string;
    onEdit: () => void;
    rowId: string;
    tagLabel: string;
    triggerLabel: string;
}) {
    const { form } = useIntlayer("dashboard-transactions");
    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button className={FACT_TRIGGER} onClick={onEdit} type="button">
                <HugeiconsIcon aria-hidden className="text-muted-foreground shrink-0" icon={Note01Icon} size={15} />
                <span className="text-muted-foreground truncate">{note || form.noteAdd.value}</span>
            </button>
            <TagPicker
                editable
                entryId={rowId}
                showTags={false}
                trigger={
                    <span className="inline-flex max-w-full shrink-0 items-center gap-1.5">
                        <HugeiconsIcon
                            aria-hidden
                            className="text-muted-foreground shrink-0"
                            icon={Tag01Icon}
                            size={15}
                        />
                        <span className="text-muted-foreground hover:text-app-ink max-w-full truncate text-start">
                            {tagLabel}
                        </span>
                    </span>
                }
                triggerClassName={`${FACT_TRIGGER} shrink-0`}
                triggerLabel={triggerLabel}
            />
            <span className="grow" />
            {author ? <Author author={author} /> : null}
        </div>
    );
}

function TransferRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="text-app-label border-border flex min-h-8 items-center justify-between gap-3 border-b last:border-b-0">
            <span className="text-muted-foreground">{label}</span>
            <span className="font-mono tabular-nums">{value}</span>
        </div>
    );
}
