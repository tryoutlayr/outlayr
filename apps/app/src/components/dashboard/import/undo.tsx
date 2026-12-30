import { useMirror } from "@outlayr/shared/lifecycle";
import { useMatch } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { Fact } from "@/components/dashboard/accounts/fields";
import { accountRows } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { keptImported } from "@/lib/app-import/extras";
import { useLanded } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { usePhoneDialog, ImportConfirm } from "./dialogs";
import { draftStore } from "./draft";
import { isInFlight, markInFlight, reconciledRepair, reconciledUndo, syncedIds } from "./repair";
import { importStore, undoable } from "./store";
import type { ImportRecord, ImportStore } from "./store";
import { balanceAfterRemoval, removedValue, undoPlan } from "./undo-value";

function useUserId() {
    return useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId });
}

export function useImportStore() {
    const userId = useUserId();
    return userId ? importStore(userId) : null;
}

export function useDraftStore() {
    const userId = useUserId();
    return userId ? draftStore(userId) : null;
}

function planFor(ledger: Parameters<typeof undoPlan>[0], target: ImportRecord, at: number) {
    const kept =
        target.source === "moneyManager" ||
        target.source === "tuCaja" ||
        target.source === "bluecoins" ||
        target.source === "moneyPro" ||
        target.source === "churupitos"
            ? keptImported(target.id)
            : null;
    return undoPlan(ledger, target, kept, at);
}

function useUndoImport() {
    const store = useImportStore();
    const committer = useLedgerCommitter();
    const { history } = useIntlayer("dashboard-import");
    return (record: ImportRecord) => {
        if (!store) {
            return;
        }
        const latest = store.snapshot().find((row) => row.id === record.id) ?? record;
        if (latest.repairPending) {
            toast.error(history.undoRepairPending.value);
            return;
        }
        const target = undoable(store.snapshot());
        if (target?.id !== latest.id) {
            toast.error(history.onlyLast.value);
            return;
        }
        const now = Date.now();
        const { rows, count: removedCount, account } = planFor(committer.current(), target, now);
        const accountName = account?.name;
        let description: string | undefined;
        if (removedCount > 0) {
            description = accountName
                ? history.undoRemovedFrom({ account: accountName, count: removedCount })
                : history.undoRemoved({ count: removedCount });
        }
        store.change(target.id, { undoPending: true, undoneAt: now });
        const toastId = toast(history.importUndone.value, {
            action: { label: history.dismiss.value, onClick: () => toast.dismiss(toastId) },
            description,
        });
        const release = markInFlight(target.id);
        void committer
            .commit(rows)
            .then((saved) => {
                if (saved) {
                    store.change(target.id, { undoPending: false });
                    return;
                }
                store.change(target.id, { undoPending: false, undoneAt: null });
                toast.dismiss(toastId);
                const errorId = toast.error(history.undoFailed.value, {
                    action: { label: history.dismiss.value, onClick: () => toast.dismiss(errorId) },
                    description: history.undoFailedBody.value,
                });
            })
            .finally(release);
    };
}

/**
 * A repair or an undo whose commit never settled keeps its flag, which hides Undo. Once the ledger has synced
 * and nothing can still be replayed, the ledger is the truth and the record can let go.
 */
export function useImportReconcile(store: ImportStore | null, records: readonly ImportRecord[]) {
    const committer = useLedgerCommitter();
    const { ledger } = useDashboard();
    const landed = useLanded();
    const present = syncedIds(ledger.books);
    // A subscription, not a bare call: the compiler would cache the count for as long as the committer lives.
    const replayable = useSyncExternalStore(committer.subscribe, committer.replayable, committer.replayable);
    useMirror([landed, present, records, replayable], () => {
        if (!(landed && store) || committer.replayable() !== 0) {
            return;
        }
        for (const record of records) {
            if (isInFlight(record.id)) {
                continue;
            }
            if (record.repairPending) {
                store.change(record.id, reconciledRepair(record));
            } else if (record.undoPending) {
                store.change(record.id, reconciledUndo(record, present));
            }
        }
    });
}

export function UndoDialog({ record, trigger }: { record: ImportRecord; trigger: ReactElement }) {
    const { cancel, flow, undoDialog } = useIntlayer("dashboard-import");
    const phone = usePhoneDialog();
    const [open, setOpen] = useState(false);
    const undo = useUndoImport();
    const { ledger, overview } = useDashboard();
    const { money } = useDisplayFormat();
    const plan = planFor(ledger, record, ledger.now);
    const account = plan.account && accountRows(ledger, overview).find((row) => row.id === plan.account?.localId);
    const removed = account ? removedValue(ledger, account.id, plan.ids) : 0;
    const removedCount = plan.count;
    const description = phone ? record.name : flow.undoBody({ file: record.name });
    return (
        <ImportConfirm
            cancelLabel={cancel}
            confirmLabel={undoDialog.confirm}
            description={description}
            onClose={() => setOpen(false)}
            onConfirm={() => {
                setOpen(false);
                undo(record);
            }}
            onOpenChange={setOpen}
            open={open}
            title={undoDialog.title}
            trigger={trigger}
        >
            <div className="border-app-rule border-t">
                <Fact label={undoDialog.entriesRemoved}>{removedCount.toLocaleString()}</Fact>
                {account ? (
                    <Fact label={undoDialog.balanceAfter({ account: account.name })}>
                        {money(balanceAfterRemoval(account.balance, removed), account.currency)}
                    </Fact>
                ) : null}
            </div>
            <p className="text-muted-foreground text-app-label px-1 pt-2 leading-5">
                {phone ? undoDialog.laterStays : flow.reimport}
            </p>
        </ImportConfirm>
    );
}
