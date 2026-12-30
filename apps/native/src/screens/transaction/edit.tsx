import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";

import { CloseToolbar } from "@/components/close-toolbar";
import { notifyEditsNotRestored } from "@/components/edits-discarded-snackbar";
import { RestingSheetFrame } from "@/components/resting-sheet-frame";
import { ScreenHeader } from "@/components/screen-header";
import { TransactionForm } from "@/components/transaction-form";
import type { TransactionFormDraft } from "@/components/transaction-form";
import { useDatabase } from "@/contexts/local-data-context";
import { useTakesOthers } from "@/data/entry-ownership";
import { useLiveRead } from "@/data/live-query";
import { getTransactionById } from "@/data/transactions-core";
import type { Transaction } from "@/data/transactions-core";
import { savedTransfer } from "@/data/transfers-core";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { transactions } from "@/db/schema";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useLeaveWhenGone } from "@/hooks/use-leave-when-gone";
import { useRestingSheet } from "@/hooks/use-resting-sheet";
import { useTranslation } from "@/i18n/context";
import { createDraftStash } from "@/lib/draft-stash";
import { useWhen } from "@/lib/lifecycle";
import { EditTransfer } from "@/screens/transfers/edit";
import { markReviewedCommand } from "@/state/review-commands";
import { useAtomCommand } from "@/state/use-atom-command";

export function EditTransaction({ id }: { id: string }) {
    const router = useRouter();
    const db = useDatabase();
    // Read synchronously: the database is open and the driver is on the JS thread, so the form never mounts empty.
    const [initial] = useState(() => {
        const row = id ? getTransactionById(db, id) : null;
        const purchase = row?.feeForId ? getTransactionById(db, row.feeForId) : null;
        return purchase != null && purchase.deletedAt == null ? purchase : row;
    });
    const [transferId] = useState(() =>
        initial?.transferId != null && savedTransfer(db, initial.transferId) !== null ? initial.transferId : null
    );

    useLeaveWhenGone(initial == null, () => router.back());

    if (initial == null) {
        return null;
    }
    if (transferId !== null) {
        return <EditTransfer id={transferId} />;
    }
    return <TransactionSheet initial={initial} />;
}

/** Edits an "Edits discarded" Undo carries back, with the version they were made on. */
const entryDrafts = createDraftStash<{ edits: TransactionFormDraft; updatedAt: number }>();

function TransactionSheet({ initial }: { initial: Transaction }) {
    const router = useRouter();
    const db = useDatabase();
    const readDraft = useRef<(() => TransactionFormDraft) | null>(null);
    const markReviewed = useAtomCommand(markReviewedCommand);
    const opened = initial.updatedAt.getTime();
    const version = useRef<number | null>(opened);
    const live = useLiveRead(
        transactions,
        () => getTransactionById(db, initial.id),
        [db, initial.id],
        (a, b) => a?.updatedAt.getTime() === b?.updatedAt.getTime()
    );
    const review = async () => {
        const result = await markReviewed({ db, ids: [initial.id] });
        const reviewed = AsyncResult.isSuccess(result) ? result.value[0] : undefined;
        if (version.current === opened && reviewed?.from.getTime() === opened) {
            version.current = reviewed.updatedAt.getTime();
        }
    };
    // Opening an auto-logged entry is what reviews it, and no handler runs on open.
    useWhen(initial.unreviewed, () => {
        void review();
    });
    // Only edits made on this version come back: older ones would overwrite whatever changed it.
    const [restore] = useState(() => {
        const held = entryDrafts.take(initial.id);
        return held?.updatedAt === opened ? held.edits : undefined;
    });
    const { handOff, leave, setDirty } = useDiscardGuard({
        restore: (edits: TransactionFormDraft) => {
            const current = getTransactionById(db, initial.id);
            if (current == null || current.deletedAt !== null || current.updatedAt.getTime() !== version.current) {
                notifyEditsNotRestored();
                return;
            }
            entryDrafts.put(initial.id, { edits, updatedAt: current.updatedAt.getTime() });
            router.push(`/transactions/${initial.id}`);
        },
        snapshot: () => readDraft.current?.() ?? null,
    });
    const t = useTranslation();
    const deleteBlocked = useTakesOthers(db)("row", initial.id);
    const { requestDelete } = useDeferredDelete("row");
    const { awake, height, rest, sheet } = useRestingSheet(t("common.edit"));

    // Only the tap that leaves deletes: a second one, or one during a save, would flush the first's undo.
    const deleteTransaction = () => {
        if (leave()) {
            requestDelete(initial.id);
        }
    };

    return (
        <>
            <Stack.Screen options={sheet} />
            <ScreenHeader title={awake ? t("common.edit") : undefined} />
            <CloseToolbar placement="left" />
            <RestingSheetFrame height={height}>
                <TransactionForm
                    db={db}
                    deleteBlocked={deleteBlocked}
                    draftRef={readDraft}
                    initial={initial}
                    live={live}
                    mode="edit"
                    onDelete={deleteTransaction}
                    onDirtyChange={setDirty}
                    onDone={() => {
                        version.current = null;
                        leave();
                    }}
                    onHandOff={handOff}
                    rest={rest}
                    restore={restore}
                    versionRef={version}
                />
            </RestingSheetFrame>
        </>
    );
}
