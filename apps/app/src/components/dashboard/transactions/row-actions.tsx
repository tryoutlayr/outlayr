import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { entryEdit, toCategory } from "@/lib/bulk-writes";
import type { LedgerRow } from "@/lib/dashboard-series-ledger";
import { reviewedEntry } from "@/lib/entry-writes";
import type { EntryDraft } from "@/lib/entry-writes";
import { recordBooks } from "@/lib/ledger-db";

import { merchantOf } from "./entry-form-parts";
import { entryNotices } from "./use-delete";
import { useHandler } from "./use-handler";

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
    return { categorize, reviewed };
}
