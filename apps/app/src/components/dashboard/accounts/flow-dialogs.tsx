import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { EntryDialog } from "@/components/dashboard/transactions/entry-form";
import { ReceiptDialog } from "@/components/dashboard/transactions/receipt-dialog";
import { TransferDialog, TransferNoAccounts } from "@/components/dashboard/transactions/transfer-dialog";
import { transferAccounts } from "@/lib/transfer-create";

import { AccountForm } from "./account-form";
import { CheckDialog } from "./check-dialog";
import { ArchiveDialog, DeleteDialog } from "./confirm-dialogs";
import { useAccountFlows } from "./flows";
import type { AccountFlow } from "./flows";
import { MoveDialog } from "./move-dialog";
import { PurchaseEditForm } from "./purchase-edit-form";
import { PurchaseForm } from "./purchase-form";
import { ScanDialog } from "./scan-dialog";

/** The dialog for one flow; an account gone from under it, deleted on another device, closes it. */
export default function FlowDialogs({
    flow,
    onClose,
    onExited,
    onSwitch,
    open,
}: {
    flow: AccountFlow;
    onClose: () => void;
    /** Each flow owns its dialog and unmounts after its close motion. */
    onExited?: () => void;
    onSwitch: (flow: AccountFlow) => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const { open: openFlow } = useAccountFlows();
    if (flow.kind === "entry") {
        return <EntryDialog flow={flow} onClose={onClose} onExited={onExited} onSwitch={onSwitch} open={open} />;
    }
    if (flow.kind === "receipt") {
        return <ReceiptDialog flow={flow} onClose={onClose} onExited={onExited} onSwitch={onSwitch} open={open} />;
    }
    if (flow.kind === "transfer") {
        const choices = new Set(transferAccounts(ledger.books).map((row) => row.localId));
        const from = flow.seed?.fromId ?? flow.accountId ?? [...choices][0];
        const onKind = flow.kinds
            ? (income: boolean) => onSwitch({ accountId: from, income, kind: "entry" })
            : undefined;
        if (from === undefined || new Set([...choices, from]).size < 2) {
            return (
                <TransferNoAccounts
                    onClose={onClose}
                    onCreate={() => openFlow({ kind: "create", type: "bank" })}
                    onExited={onExited}
                    onKind={onKind}
                    open={open}
                />
            );
        }
        return (
            <TransferDialog
                accountId={from}
                onClose={onClose}
                onExited={onExited}
                onKind={onKind}
                open={open}
                seed={flow.seed && { ...flow.seed, fromId: from }}
            />
        );
    }
    if (flow.kind === "create") {
        return (
            <AccountForm
                account={null}
                draft={flow.draft}
                onClose={onClose}
                onExited={onExited}
                onSwitch={onSwitch}
                open={open}
                type={flow.type}
            />
        );
    }
    if (flow.kind === "purchase") {
        return (
            <PurchaseForm
                accountId={flow.accountId}
                draft={flow.draft}
                onClose={onClose}
                onExited={onExited}
                onSwitch={onSwitch}
                open={open}
                seed={flow.seed}
            />
        );
    }
    if (flow.kind === "editPurchase") {
        return (
            <PurchaseEditForm
                draft={flow.draft}
                onClose={onClose}
                onExited={onExited}
                open={open}
                planId={flow.planId}
            />
        );
    }
    if (flow.kind === "scan") {
        return (
            <ScanDialog
                accountId={flow.accountId}
                onClose={onClose}
                onExited={onExited}
                onSwitch={onSwitch}
                open={open}
            />
        );
    }
    const account = ledger.books.accounts.find((row) => row.localId === flow.accountId && row.deletedAt === null);
    if (!account) {
        return null;
    }
    switch (flow.kind) {
        case "edit": {
            return (
                <AccountForm
                    account={account}
                    draft={flow.draft}
                    onClose={onClose}
                    onExited={onExited}
                    onSwitch={onSwitch}
                    open={open}
                    type="bank"
                />
            );
        }
        case "check": {
            return <CheckDialog account={account} onClose={onClose} onExited={onExited} open={open} />;
        }
        case "archive": {
            return <ArchiveDialog account={account} onClose={onClose} onExited={onExited} open={open} />;
        }
        case "move": {
            return <MoveDialog account={account} onClose={onClose} onExited={onExited} open={open} />;
        }
        case "delete": {
            return <DeleteDialog account={account} onClose={onClose} onExited={onExited} open={open} />;
        }
        default: {
            const unhandled: never = flow;
            return unhandled;
        }
    }
}
