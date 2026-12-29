import { deletesOthers, isPartOfOthers, isTransferOfOthers } from "@outlayr/money/added-by";
import type { AddedByLedger } from "@outlayr/money/added-by";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { useSyncExternalStore } from "react";

import type { Database } from "@/db/client";
import { installmentPlans, installments, outbox, transactions, transfers } from "@/db/schema";
import { activeLedgerIsJoined, subscribeJoinedProfiles } from "@/lib/joined-profiles";

import { Meta } from "./app-meta-core";
import { deletionScope } from "./deletion-plan";

const ENTRY = {
    createdBy: transactions.createdBy,
    feeForId: transactions.feeForId,
    id: transactions.id,
    installmentId: transactions.installmentId,
    occurrencePeriod: transactions.occurrencePeriod,
    transferId: transactions.transferId,
};
const TRANSFER = { createdBy: transfers.createdBy, id: transfers.id, splitForId: transfers.splitForId };

function ledgerOf(db: Database): AddedByLedger {
    const me = Meta.getSync(db, "syncAccountSubject");
    const entry = (id: string) =>
        db.select(ENTRY).from(transactions).where(eq(transactions.id, id)).limit(1).all()[0] ?? null;
    const liveEntry = (id: string) =>
        db
            .select(ENTRY)
            .from(transactions)
            .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
            .limit(1)
            .all()[0] ?? null;
    return {
        entry,
        // Unstamped and still queued: this phone added it, and the server stamps it on arrival.
        isMine: ({ createdBy, id }) =>
            createdBy === null
                ? db
                      .select({ id: outbox.localId })
                      .from(outbox)
                      .where(and(inArray(outbox.tableName, ["transactions", "transfers"]), eq(outbox.localId, id)))
                      .limit(1)
                      .all().length > 0
                : createdBy === me,
        liveEntry,
        liveTransfer: (id) =>
            db
                .select(TRANSFER)
                .from(transfers)
                .where(and(eq(transfers.id, id), isNull(transfers.deletedAt)))
                .limit(1)
                .all()[0] ?? null,
        purchaseOf: (installmentId) => {
            const [purchase] = db
                .select({ id: installmentPlans.transactionId })
                .from(installments)
                .innerJoin(installmentPlans, eq(installmentPlans.id, installments.planId))
                .where(eq(installments.id, installmentId))
                .limit(1)
                .all();
            return purchase === undefined ? null : liveEntry(purchase.id);
        },
    };
}

/** What a delete can be asked for that may hold entries. The rest of a ledger has no authors. */
const OWNED = ["account", "category", "purchase", "row"] as const;

export type OwnedDeletion = (typeof OWNED)[number];

export const isOwnedDeletion = (kind: string): kind is OwnedDeletion => OWNED.some((one) => one === kind);

/**
 * Whether deleting it would take an entry someone else added, which in a joined profile only its owner may. The
 * server refuses it too (memberDelete.ts), so this only keeps the app from offering it.
 */
export function takesOthers(db: Database, kind: OwnedDeletion, id: string): boolean {
    if (!activeLedgerIsJoined()) {
        return false;
    }
    const ledger = ledgerOf(db);
    if (kind === "row") {
        return deletesOthers(ledger, id);
    }
    const gone = deletionScope(kind, id);
    const entries = db
        .select(ENTRY)
        .from(transactions)
        .where(and(isNull(transactions.deletedAt), gone.transactions))
        .all();
    if (entries.some((entry) => isPartOfOthers(ledger, entry))) {
        return true;
    }
    const moves = db
        .select(TRANSFER)
        .from(transfers)
        .where(and(isNull(transfers.deletedAt), gone.transfers))
        .all();
    if (moves.some((transfer) => isTransferOfOthers(ledger, transfer))) {
        return true;
    }
    // An account takes the installments paid from it, whose purchase stays.
    const orders = db
        .select({ id: installmentPlans.transactionId })
        .from(installmentPlans)
        .where(and(isNull(installmentPlans.deletedAt), gone.installmentPlans))
        .all();
    return orders.some((order) => deletesOthers(ledger, order.id));
}

/** Read as the row renders: a stamp or an edit changes the row, and only a joined profile reads anything. */
export function useTakesOthers(db: Database): (kind: OwnedDeletion, id: string) => boolean {
    const joined = useSyncExternalStore(subscribeJoinedProfiles, activeLedgerIsJoined, activeLedgerIsJoined);
    return (kind, id) => joined && takesOthers(db, kind, id);
}
