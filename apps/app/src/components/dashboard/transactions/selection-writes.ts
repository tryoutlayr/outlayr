import { firstAvailableColor } from "@outlayr/money/category-rules";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { bulkEdited, toAccount, toCategory } from "@/lib/bulk-writes";
import type { BulkChange } from "@/lib/bulk-writes";
import { categoryPush, newCategory } from "@/lib/category-writes";
import { recordBooks, useTagBooks } from "@/lib/ledger-db";
import type { Tag } from "@/lib/ledger-db";
import { createdTag, findTag, linkRows, normalizeTagName, TAG_NAME_LIMIT } from "@/lib/rule-writes";

import type { FoldedRow } from "../home/rows";
import { merchantOf, useCategoryOptions } from "./entry-form-parts";
import type { PickOption } from "./entry-form-parts";
import { useRowWrites } from "./row-actions";
import { entryNotices } from "./use-delete";

/** The checked rows, and what the writes to them read from the screen. */
export interface Selection {
    onClear: () => void;
    merchantOf: (row: FoldedRow) => string;
    picked: readonly FoldedRow[];
    tags: readonly Tag[];
}

export type SelectionCategory = PickOption & { income: boolean };

const nowMs = () => Date.now();

/** What can be written to the checked rows at once. `onDone` runs after a write, before they are unchecked. */
export function useSelectionWrites(selection: Selection | null, onDone: () => void) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter(entryNotices);
    const tagBooks = useTagBooks();
    const writes = useRowWrites();
    const words = useIntlayer("dashboard-ledger");
    const { bulk, form } = useIntlayer("dashboard-transactions");
    const expense = useCategoryOptions(ledger, false);
    const income = useCategoryOptions(ledger, true);
    const picked = selection?.picked ?? [];
    const entries = picked.flatMap((row) => ("fromId" in row ? [] : [row]));
    const ids = entries.map((row) => row.id);
    const kinds = new Set(entries.map((row) => row.income));

    const done = () => {
        onDone();
        selection?.onClear();
    };
    const detailOf = (target: string) => {
        const names = [...new Set(entries.map((row) => selection?.merchantOf(row) ?? ""))].filter(
            (each) => each !== ""
        );
        const lead = names.length === 1 ? names[0] : bulk.entries({ count: String(entries.length) }).value;
        return lead ? `${lead} · ${target}` : target;
    };
    const refuse = () => committer.notify({ failed: true, text: form.saveFailed.value });
    const edit = (change: BulkChange, target: string, first: Parameters<typeof committer.commitWithUndo>[0] = []) => {
        const current = committer.current();
        const edited = bulkEdited(
            current,
            recordBooks(db),
            picked.map((row) => row.id),
            change,
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value
        );
        if (edited.count === 0) {
            refuse();
            return;
        }
        const counts = { count: String(edited.count), skipped: String(edited.skipped) };
        committer.commitWithUndo([...first, ...edited.rows], {
            detail: detailOf(target),
            failed: form.saveFailed.value,
            text: edited.skipped === 0 ? bulk.updated(counts).value : bulk.updatedSkipped(counts).value,
        });
        done();
    };
    const tagWith = (tagId: string, tagName: string, created: boolean) => {
        const at = nowMs();
        const links = linkRows(
            tagBooks.links,
            ids.map((id) => ({ entry: { id }, tagIds: [tagId] })),
            at
        );
        committer.commitWithUndo([...(created ? [createdTag(tagId, tagName, at)] : []), ...links], {
            detail: detailOf(`#${tagName}`),
            failed: form.saveFailed.value,
            text: words.bulk.tagged({ count: String(ids.length), name: tagName }).value,
        });
        done();
    };
    const categories: SelectionCategory[] = [
        ...(kinds.has(false) ? expense.map((option) => ({ ...option, income: false })) : []),
        ...(kinds.has(true) ? income.map((option) => ({ ...option, income: true })) : []),
    ];
    return {
        categories,
        /** The name a new tag would get from the text typed, or null when it has one already or no name. */
        freshTag: (text: string) => {
            const name = normalizeTagName(text).slice(0, TAG_NAME_LIMIT);
            return name !== "" && findTag(selection?.tags ?? [], name) === undefined ? name : null;
        },
        markReviewed: () => {
            const reviewable = entries
                .filter((row) => row.feeFor === null)
                .filter((row) =>
                    ledger.books.transactions.some(
                        (doc) => doc.localId === row.id && doc.deletedAt === null && doc.unreviewed
                    )
                )
                .map((row) => row.id);
            if (reviewable.length === 0) {
                return;
            }
            if (!writes.reviewed(reviewable)) {
                refuse();
            }
            done();
        },
        setAccount: (id: string, name: string) => edit(toAccount(id), name),
        setCategory: ({ income: earned, label, value }: SelectionCategory) => edit(toCategory(value, earned), label),
        setNewCategory: (text: string) => {
            const name = normalizeTagName(text);
            if (name === "") {
                return;
            }
            const { categories: known } = committer.current().books;
            const used = new Set(
                known.flatMap((category) =>
                    category.deletedAt === null && category.color !== null ? [category.color] : []
                )
            );
            const earned = kinds.size === 1 && kinds.has(true);
            const made = newCategory(
                known,
                {
                    color: firstAvailableColor(used),
                    emoji: null,
                    icon: earned ? "MoneyBag01" : "Tag01",
                    income: earned,
                    name,
                    parentId: null,
                    preset: null,
                },
                crypto.randomUUID(),
                nowMs()
            );
            edit(toCategory(made.localId, earned), name, [categoryPush(made)]);
        },
        setNewTag: (name: string) => tagWith(crypto.randomUUID(), name, true),
        setTag: (tag: Tag) => tagWith(tag.localId, tag.name, false),
    };
}
