import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { entryEdit } from "@/lib/bulk-writes";
import type { BulkChange, EditRefusal } from "@/lib/bulk-writes";
import { isPlanProblem } from "@/lib/entry-writes";
import { trackPlanMove } from "@/lib/launch-analytics";
import { recordBooks } from "@/lib/ledger-db";

import { merchantOf } from "./entry-form-parts";
import { entryNotices } from "./use-delete";
import { useHandler } from "./use-handler";

export type EntryCommit = (change: BulkChange, undoText?: string) => EditRefusal | null;

export function useEntryCommit(rowId: string): EntryCommit {
    const committer = useLedgerCommitter(entryNotices);
    const db = useLedgerDb();
    const { form } = useIntlayer("dashboard-transactions");
    return useHandler((change: BulkChange, undoText?: string): EditRefusal | null => {
        const current = committer.current();
        const edit = entryEdit(
            current,
            recordBooks(db),
            rowId,
            change,
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value
        );
        if ("refusal" in edit) {
            return edit.refusal;
        }
        const counted = (kept: boolean) => {
            if (kept) {
                trackPlanMove(edit.rows);
            }
        };
        if (undoText === undefined) {
            void committer.commit(edit.rows, { failed: form.saveFailed.value }).then(counted);
        } else {
            void committer
                .commitWithUndo(edit.rows, { failed: form.saveFailed.value, text: undoText })
                .settled.then(({ status }) => counted(status === "saved"));
        }
        return null;
    });
}

export function useRefusalText() {
    const { form } = useIntlayer("dashboard-transactions");
    return (refusal: EditRefusal | null) => {
        if (refusal === "amount" || refusal === "fee") {
            return form.amountRequired.value;
        }
        if (refusal === "date") {
            return form.dateRequired.value;
        }
        if (refusal === "time") {
            return form.timeRequired.value;
        }
        if (refusal === "split") {
            return form.splitOff.value;
        }
        if (isPlanProblem(refusal)) {
            return form[refusal].value;
        }
        if (refusal === "rate") {
            return form.rateRequired.value;
        }
        if (refusal === "rateMissing") {
            return form.rateMissing.value;
        }
        if (refusal === "category") {
            return form.categoryRequired.value;
        }
        return form.saveFailed.value;
    };
}
