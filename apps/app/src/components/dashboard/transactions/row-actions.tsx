import { firstAvailableColor } from "@outlayr/money/category-rules";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { entryEdit, toCategory } from "@/lib/bulk-writes";
import { categoryPush, newCategory } from "@/lib/category-writes";
import type { Ledger, LedgerRow } from "@/lib/dashboard-series-ledger";
import { reviewedEntry } from "@/lib/entry-writes";
import type { EntryDraft, EntryValues } from "@/lib/entry-writes";
import { recordBooks } from "@/lib/ledger-db";
import type { RecordBooks } from "@/lib/ledger-db";

import { merchantOf } from "./entry-form-parts";
import { entryNotices } from "./use-delete";
import { useHandler } from "./use-handler";

function categoryRows(
    current: Ledger,
    records: RecordBooks,
    row: LedgerRow,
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

export function useRowWrites() {
    const committer = useLedgerCommitter(entryNotices);
    const db = useLedgerDb();
    const { form } = useIntlayer("dashboard-transactions");
    const { inline, review } = useIntlayer("dashboard-ledger");
    const reviewed = useHandler((ids: readonly string[], onUndone?: () => void, draft?: EntryDraft) => {
        const current = committer.current();
        const selected = new Set(ids);
        const at = Date.now();
        const entries = current.books.transactions.filter(
            (doc) => selected.has(doc.localId) && doc.deletedAt === null && doc.unreviewed
        );
        if (entries.length === 0 || (draft && ids.length !== 1)) {
            return false;
        }
        const rows = entries.flatMap((doc) => reviewedEntry(current, doc, at, draft));
        committer.commitWithUndo(rows, {
            failed: form.saveFailed.value,
            onUndone,
            text: review.marked({ count: String(entries.length) }).value,
        });
        return true;
    });
    const categorize = useHandler((row: LedgerRow, categoryId: string) => {
        const current = committer.current();
        const edited = entryEdit(
            current,
            recordBooks(db),
            row.id,
            toCategory(categoryId, row.income),
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value
        );
        if ("rows" in edited) {
            committer.commitWithUndo(edited.rows, { failed: form.saveFailed.value, text: inline.categorySaved.value });
        }
    });
    /** Files the entry under a category that does not exist yet. False when the entry cannot take it. */
    const categorizeAsNew = useHandler((row: LedgerRow, name: string) => {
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
    });
    return { categorize, categorizeAsNew, reviewed };
}
