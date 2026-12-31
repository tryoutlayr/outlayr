import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { decimalsFor } from "@outlayr/money/currency";
import { isBalanced, unallocated } from "@outlayr/money/split";
import type { Allocation } from "@outlayr/money/split";
import { addPart, openDraft, removePart, setPartAmount } from "@outlayr/money/split-draft";
import { useId, useState } from "react";
import type { ClipboardEvent } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { flowInside } from "@/components/ui/flow-motion";
import { Input } from "@/components/ui/input";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import type { Doc } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { carriesLabel } from "@/lib/labelled-amount";
import { recordBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { splitRows } from "@/lib/record-writes";
import { allocationsOf, partsFromAllocations, settleParts, withAllocations } from "@/lib/split-parts";
import type { PartRow } from "@/lib/split-parts";

import { Pick as CategoryPick, useCategoryNoun, useCategoryOptions } from "./entry-form-parts";

export type SplitEntry = Pick<Doc, "amount" | "categoryId" | "income" | "localId" | "receipt"> & { currency: string };

const nowMs = () => Date.now();

export interface SplitDialogProps {
    entry: SplitEntry;
    onClose: () => void;
    parts: readonly Allocation[];
}

export function SplitDialog({ entry, onClose, parts: saved }: SplitDialogProps) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const { form, record } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const locale = useNumberLocale();
    const formId = useId();
    const warnBase = useId();
    const options = useCategoryOptions(ledger, entry.income);
    const categoryNoun = useCategoryNoun();
    const [rows, setRows] = useState<PartRow[]>(() =>
        partsFromAllocations(
            saved.length > 1
                ? saved.map(({ amount, categoryId }) => ({ amount, categoryId }))
                : openDraft(entry.amount, entry.categoryId, decimalsFor(entry.currency))
        )
    );
    const [problems, setProblems] = useState<ReadonlySet<number>>(() => new Set<number>());
    const decimals = decimalsFor(entry.currency);
    const [ids, setIds] = useState(() => rows.map(() => crypto.randomUUID()));
    const settled = settleParts(rows, entry.amount, entry.currency, decimals, locale);
    const allocations = allocationsOf(settled.rows);
    const left = unallocated(entry.amount, allocations, decimals);
    const complete = rows.every((row) => row.categoryId !== null);
    const balanced = isBalanced(entry.amount, allocations, decimals);
    const pending = settled.pending.length > 0;
    const warnIdOf = (index: number) => `${warnBase}-part-${index}`;
    const mark = (index: number, shown: boolean) =>
        setProblems((current) => {
            if (current.has(index) === shown) {
                return current;
            }
            const next = new Set(current);
            if (shown) {
                next.add(index);
            } else {
                next.delete(index);
            }
            return next;
        });
    const commit = (next: readonly Allocation[]) => {
        const writes = splitRows(recordBooks(db), { amount: entry.amount, id: entry.localId }, next, decimals, nowMs());
        if (writes === null) {
            return;
        }
        onClose();
        if (writes.length > 0) {
            void committer.commit(writes, { failed: record.splitFailed.value });
        }
    };
    const shownOf = (row: PartRow) => row.text ?? draftAmount(row.amount, entry.currency, locale);
    const settle = () => {
        const final = settleParts(rows, entry.amount, entry.currency, decimals, locale);
        setRows(final.rows);
        setProblems(new Set(final.pending));
    };
    const change = (index: number, text: string, input: HTMLInputElement) => {
        const row = rows[index];
        if (row === undefined) {
            return;
        }
        if (readCurrencyAmount(text, entry.currency, locale) === null) {
            // State unchanged, so React would not repaint the refused key.
            input.value = shownOf(row);
            return;
        }
        setRows(rows.map((each, at) => (at === index ? { ...each, text } : each)));
        mark(index, false);
    };
    const paste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData("text");
        // An apostrophe groups thousands, so its paste takes the reader's last-mark rule too.
        if (!carriesLabel(pasted)) {
            return;
        }
        event.preventDefault();
        const row = rows[index];
        if (row === undefined) {
            return;
        }
        const read = readPastedAmount(pasted, entry.currency, locale);
        if (read === null) {
            mark(index, true);
            return;
        }
        let { text } = read;
        if (read.publish) {
            text = read.amount === null ? "" : draftAmount(read.amount, entry.currency, locale);
        }
        setRows(rows.map((each, at) => (at === index ? { ...each, text } : each)));
        mark(index, false);
    };
    const remove = (index: number) => {
        const final = settleParts(rows, entry.amount, entry.currency, decimals, locale);
        const kept = final.rows.filter((_, at) => at !== index);
        setRows(withAllocations(kept, removePart(allocationsOf(final.rows), index, decimals)));
        setIds(ids.filter((_, at) => at !== index));
        setProblems(new Set());
    };
    const add = () => {
        const final = settleParts(rows, entry.amount, entry.currency, decimals, locale);
        setRows(withAllocations(final.rows, addPart(allocationsOf(final.rows), null)));
        setIds([...ids, crypto.randomUUID()]);
        setProblems(new Set());
    };
    const fillRest = () => {
        const final = settleParts(rows, entry.amount, entry.currency, decimals, locale);
        const before = allocationsOf(final.rows);
        const last = before.length - 1;
        const remaining = unallocated(entry.amount, before, decimals);
        const filled = setPartAmount(entry.amount, before, last, (before[last]?.amount ?? 0) + remaining, decimals);
        // The last row is the one the fill rewrote, so a draft there no longer describes it.
        setRows(withAllocations(final.rows, filled).map((row, at) => (at === last ? { ...row, text: null } : row)));
        setProblems(new Set());
    };
    return (
        <Dialog onOpenChange={(open) => !open && onClose()} open>
            <DialogContent variant="inset" size="sm">
                <form
                    id={formId}
                    onSubmit={(event) => {
                        event.preventDefault();
                        const final = settleParts(rows, entry.amount, entry.currency, decimals, locale);
                        if (final.pending.length > 0) {
                            setRows(final.rows);
                            setProblems(new Set(final.pending));
                            return;
                        }
                        setRows(final.rows);
                        setProblems(new Set());
                        const parts = allocationsOf(final.rows);
                        if (complete && isBalanced(entry.amount, parts, decimals)) {
                            commit(parts);
                        }
                    }}
                >
                    <DialogHeader title={record.split.value} />
                    <DialogBody className="flex flex-col gap-2" ref={flowInside}>
                        {rows.map((row, index) => {
                            const warned = problems.has(index);
                            return (
                                <div className="flex items-center gap-2" key={ids[index]}>
                                    <div className="min-w-0 flex-1">
                                        <CategoryPick
                                            invalid={row.categoryId === null}
                                            noun={categoryNoun}
                                            onPick={(categoryId) =>
                                                setRows((current) =>
                                                    current.map((each, at) =>
                                                        at === index ? { ...each, categoryId } : each
                                                    )
                                                )
                                            }
                                            options={options}
                                            placeholder={record.chooseCategory.value}
                                            quiet={false}
                                            value={row.categoryId}
                                        />
                                    </div>
                                    <div className="flex w-28 flex-col gap-0.5">
                                        <Input
                                            aria-describedby={warned ? warnIdOf(index) : undefined}
                                            aria-invalid={warned || undefined}
                                            aria-label={record.split.value}
                                            className="w-full text-right font-mono tabular-nums"
                                            inputMode="decimal"
                                            look="panel"
                                            onBlur={settle}
                                            onChange={(event) => change(index, event.target.value, event.target)}
                                            onFocus={(event) => event.target.select()}
                                            onPaste={(event) => paste(index, event)}
                                            value={shownOf(row)}
                                        />
                                        {warned ? (
                                            <span
                                                className="text-destructive text-app-label"
                                                id={warnIdOf(index)}
                                                role="alert"
                                            >
                                                {form.amountRequired}
                                            </span>
                                        ) : null}
                                    </div>
                                    <Button
                                        aria-label={record.removePart.value}
                                        disabled={rows.length < 2}
                                        look="panel"
                                        onClick={() => remove(index)}
                                        size="icon-sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        <HugeiconsIcon icon={Cancel01Icon} size={14} />
                                    </Button>
                                </div>
                            );
                        })}
                        <Button
                            className="self-start"
                            look="panel"
                            onClick={add}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={Add01Icon} size={14} />
                            {record.addCategory}
                        </Button>
                        <div className="border-border text-app-label flex items-center justify-between gap-3 border-t pt-3">
                            <span className={balanced ? "text-muted-foreground" : "text-destructive"}>
                                {balanced
                                    ? record.balanced
                                    : record.left({ amount: money(left, entry.currency, "auto") })}
                            </span>
                            {balanced ? null : (
                                <Button look="panel" onClick={fillRest} size="sm" type="button" variant="ghost">
                                    {record.fillRest}
                                </Button>
                            )}
                        </div>
                    </DialogBody>
                    <DialogFooter>
                        {saved.length > 1 ? (
                            <Button
                                className="sm:mr-auto"
                                look="panel"
                                onClick={() => commit([])}
                                type="button"
                                variant="ghost"
                            >
                                {record.removeSplit}
                            </Button>
                        ) : null}
                        <Button look="panel" onClick={onClose} type="button" variant="outline">
                            {record.cancel}
                        </Button>
                        <Button disabled={!complete || pending || !balanced} form={formId} look="panel" type="submit">
                            {record.save}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
