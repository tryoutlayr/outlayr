import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { Skeleton } from "skullet/react";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { archivedAccount, deletedAccount } from "@/lib/account-writes";
import { useEntryOwnership } from "@/lib/entry-ownership";
import type { LedgerBooks } from "@/lib/ledger-books";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { Row } from "./fields";
import { accountFacts, heldBalance, netAfterDelete } from "./model";
import type { AccountFacts } from "./model";

type Account = LedgerBooks["accounts"][number];

const sampleFacts = (balance: number): AccountFacts => ({
    adjustments: 0,
    balance,
    netAfter: 0,
    plans: 0,
    transactions: 1,
    transfers: 0,
});

export function ArchiveDialog({
    account,
    onClose,
    onExited,
    open,
}: {
    account: Account;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const { flows } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const navigate = useNavigate();
    const known = accountFacts(ledger, account.localId);
    const facts = known ?? sampleFacts(heldBalance(ledger, account.localId));
    const archive = () => {
        const at = Date.now();
        onClose();
        committer.commitWithUndo([archivedAccount(account, at, at)], {
            after: navigate({ to: "/accounts", viewTransition: viewTransition("push-left", { back: true }) }),
            failed: flows.archiveFailed({ name: account.name }).value,
            text: flows.archivedToast({ name: account.name }).value,
        });
    };
    return (
        <AlertDialog
            onOpenChange={(next) => (next ? null : onClose())}
            onOpenChangeComplete={(next) => (next ? null : onExited?.())}
            open={open}
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{flows.archiveTitle({ name: account.name })}</AlertDialogTitle>
                    <AlertDialogDescription className="text-wrap">{flows.archiveBody}</AlertDialogDescription>
                </AlertDialogHeader>
                <Skeleton loading={known === null}>
                    <div>
                        <Row label={flows.balance}>{money(facts.balance, account.currency)}</Row>
                        <Row label={flows.transactionsKept}>{facts.transactions}</Row>
                        <Row label={flows.netWorthAfter}>{money(facts.netAfter, ledger.currency)}</Row>
                    </div>
                </Skeleton>
                <AlertDialogFooter className="grid grid-cols-2 gap-2">
                    <AlertDialogCancel variant="secondary">{flows.cancel}</AlertDialogCancel>
                    <AlertDialogAction disabled={known === null} onClick={archive} variant="default">
                        {flows.archive}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export function DeleteDialog({
    account,
    onClose,
    onExited,
    open,
}: {
    account: Account;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const { flows } = useIntlayer("dashboard-accounts");
    const { bulk } = useIntlayer("dashboard-ledger");
    const { takesOthers } = useEntryOwnership();
    const { money } = useDisplayFormat();
    const navigate = useNavigate();
    const known = accountFacts(ledger, account.localId);
    const facts = known ?? sampleFacts(heldBalance(ledger, account.localId));
    // Read only while the question is up: it builds the whole delete.
    const blocked = open && takesOthers(deletedAccount(ledger.books, account, 0));
    const nothing = facts.transactions + facts.adjustments + facts.transfers + facts.plans === 0;
    let body: ReactNode = nothing ? flows.deleteEmptyBody : flows.deleteBody;
    if (blocked) {
        body = bulk.holdsOthers;
    }
    const remove = () => {
        const rows = deletedAccount(committer.current().books, account, Date.now());
        onClose();
        committer.commitWithUndo(rows, {
            after: navigate({ to: "/accounts", viewTransition: viewTransition("push-left", { back: true }) }),
            detail: nothing ? undefined : flows.deleteToastDetail.value,
            failed: flows.deleteFailed({ name: account.name }).value,
            text: flows.deletedToast.value,
        });
    };
    return (
        <AlertDialog
            onOpenChange={(next) => (next ? null : onClose())}
            onOpenChangeComplete={(next) => (next ? null : onExited?.())}
            open={open}
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{flows.deleteTitle({ name: account.name })}</AlertDialogTitle>
                    <AlertDialogDescription className="text-wrap">{body}</AlertDialogDescription>
                </AlertDialogHeader>
                <Skeleton loading={known === null}>
                    <div>
                        {nothing ? (
                            <Row label={flows.balance}>{money(facts.balance, account.currency)}</Row>
                        ) : (
                            <>
                                <Row label={flows.transactionsKept}>{facts.transactions}</Row>
                                <Row label={flows.transfersDeleted}>{facts.transfers}</Row>
                                <Row label={flows.plansDeleted}>{facts.plans}</Row>
                                <Row label={flows.adjustmentsDeleted}>{facts.adjustments}</Row>
                            </>
                        )}
                        <Row label={flows.netWorthAfter}>
                            {money(netAfterDelete(ledger, account) ?? 0, ledger.currency)}
                        </Row>
                    </div>
                </Skeleton>
                <AlertDialogFooter className="grid grid-cols-2 gap-2">
                    <AlertDialogCancel variant="secondary">{flows.cancel}</AlertDialogCancel>
                    <AlertDialogAction disabled={known === null || blocked} onClick={remove} variant="destructive">
                        {flows.deleteAccount}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
