import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";

import { CloseToolbar } from "@/components/close-toolbar";
import { notifyEditsNotRestored } from "@/components/edits-discarded-snackbar";
import { RestingSheetFrame } from "@/components/resting-sheet-frame";
import { ScreenHeader } from "@/components/screen-header";
import TransferEditor from "@/components/transfer-editor";
import type { TransferEditorDraft } from "@/components/transfer-editor";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import { useTakesOthers } from "@/data/entry-ownership";
import { sameSavedTransfer, savedTransfer } from "@/data/transfers-core";
import type { SavedTransfer } from "@/data/transfers-core";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useLeaveWhenGone } from "@/hooks/use-leave-when-gone";
import { useRestingSheet } from "@/hooks/use-resting-sheet";
import { useTranslation } from "@/i18n/context";
import { createDraftStash } from "@/lib/draft-stash";
import { notifyFailure, notifySuccess } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { unlinkLoanPaymentCommand } from "@/state/loans-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** Edits an "Edits discarded" Undo carries back, with the transfer as it was then. */
const transferDrafts = createDraftStash<{ edits: TransferEditorDraft; saved: SavedTransfer }>();

export function EditTransfer({ id }: { id: string }) {
    const router = useRouter();
    const db = useDatabase();
    const t = useTranslation();
    const haptics = useHaptics();
    const accounts = useAccounts(db);
    const deleteBlocked = useTakesOthers(db)("row", id);
    const { requestDelete } = useDeferredDelete("row");
    const { awake, height, rest, sheet } = useRestingSheet(t("transfers.title"));
    const [saved] = useState(() => savedTransfer(db, id));
    const [unlinkBusy, setUnlinkBusy] = useState(false);
    const readDraft = useRef<(() => TransferEditorDraft) | null>(null);
    // Only edits made on this transfer come back: older ones would overwrite whatever changed it.
    const [restore] = useState(() => {
        const held = transferDrafts.take(id);
        return held !== undefined && saved !== null && sameSavedTransfer(held.saved, saved) ? held.edits : undefined;
    });
    const { leave, setDirty } = useDiscardGuard(
        {
            restore: (edits: TransferEditorDraft) => {
                const current = savedTransfer(db, id);
                if (saved === null || current === null || !sameSavedTransfer(saved, current)) {
                    notifyEditsNotRestored();
                    return;
                }
                transferDrafts.put(id, { edits, saved });
                router.push(`/transactions/transfers/${id}`);
            },
            snapshot: () => readDraft.current?.() ?? null,
        },
        restore !== undefined
    );
    const unlink = useAtomAction(
        unlinkLoanPaymentCommand,
        {
            onFailure: (cause) => {
                console.error("Failed to unlink the loan payment", cause);
                haptics("error");
                setUnlinkBusy(false);
                notifyFailure({ title: t("accounts.error.saveFailed") });
            },
            onSuccess: (transactionId) => {
                haptics("success");
                setUnlinkBusy(false);
                if (leave()) {
                    notifySuccess({
                        actionLabel: t("common.edit"),
                        onActionPress: () => router.push(`/transactions/${transactionId}`),
                        title: t("loans.unlink.toast"),
                    });
                }
            },
        },
        SILENT
    );
    const targetAccount =
        saved === null ? null : (accounts.find((account) => account.id === saved.toAccountId) ?? null);
    const canUnlink = targetAccount !== null && targetAccount.loanTermMonths !== null;

    useLeaveWhenGone(saved === null, () => router.back());

    if (saved === null) {
        return null;
    }

    return (
        <>
            <Stack.Screen options={sheet} />
            <ScreenHeader title={awake ? t("transfers.title") : undefined} />
            <CloseToolbar placement="left" />

            <RestingSheetFrame height={height}>
                <TransferEditor
                    deleteBlocked={deleteBlocked}
                    draftRef={readDraft}
                    onDelete={() => {
                        if (leave()) {
                            requestDelete(id);
                        }
                    }}
                    onDirtyChange={setDirty}
                    onDone={leave}
                    rest={rest}
                    restore={restore}
                    saved={saved}
                    unlink={
                        canUnlink
                            ? {
                                  busy: unlinkBusy,
                                  label: t("loans.unlink.action"),
                                  onPress: () => {
                                      if (unlinkBusy) {
                                          return;
                                      }
                                      setUnlinkBusy(true);
                                      unlink({ db, transferId: saved.id });
                                  },
                              }
                            : undefined
                    }
                />
            </RestingSheetFrame>
        </>
    );
}
