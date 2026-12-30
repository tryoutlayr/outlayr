import { deletesOthers, isPartOfOthers, isTransferOfOthers } from "@outlayr/money/added-by";
import type { AddedByLedger, StampedEntry, StampedTransfer } from "@outlayr/money/added-by";
import { useQuery } from "@tanstack/react-query";
import { useMatch } from "@tanstack/react-router";

import { useDashboard } from "@/components/dashboard/shell/dashboard";

import type { LedgerBooks } from "./ledger-books";
import type { CommitRow } from "./ledger-committer";
import { authorId, unsentOf } from "./profile-authors";
import { activeProfileOf, profilesOf, profilesQuery } from "./profile-registry";
import type { Schedule } from "./recurring";

type Books = Pick<LedgerBooks, "installmentPlans" | "installments" | "transactions" | "transfers">;

export interface EntryOwnership {
    /** Whether deleting that one entry or transfer is only for its owner or whoever added it. */
    deletesOthers: (id: string) => boolean;
    /** Pausing, resuming or deleting a subscription takes its charge ahead with it. */
    holdsOthers: (schedule: Pick<Schedule, "carrier">, now: number) => boolean;
    /** Whether this write deletes a part of an entry someone else added. */
    takesOthers: (rows: readonly CommitRow[]) => boolean;
}

const ALL_MINE: EntryOwnership = {
    deletesOthers: () => false,
    holdsOthers: () => false,
    takesOthers: () => false,
};

const live = <Row extends { deletedAt: number | null }>(row: Row | undefined) =>
    row === undefined || row.deletedAt !== null ? null : row;

const entryOf = (row: Books["transactions"][number] | null | undefined): StampedEntry | null =>
    row
        ? {
              createdBy: row.createdBy ?? null,
              feeForId: row.feeForId ?? null,
              id: row.localId,
              installmentId: row.installmentId ?? null,
              occurrencePeriod: row.occurrencePeriod ?? null,
              transferId: row.transferId ?? null,
          }
        : null;

const transferOf = (row: Books["transfers"][number] | null): StampedTransfer | null =>
    row && { createdBy: row.createdBy ?? null, id: row.localId, splitForId: row.splitForId ?? null };

/** What a member of the profile may delete. The server refuses the rest too (memberDelete.ts in the backend). */
export function ownershipIn(books: Books, viewerId: string | null): EntryOwnership {
    const entries = new Map(books.transactions.map((row) => [row.localId, row]));
    const transfers = new Map(books.transfers.map((row) => [row.localId, row]));
    const installments = new Map(books.installments.map((row) => [row.localId, row]));
    const plans = new Map(books.installmentPlans.map((row) => [row.localId, row]));
    const ledger: AddedByLedger = {
        entry: (id) => entryOf(entries.get(id)),
        isMine: ({ createdBy, id }) => {
            const row = entries.get(id) ?? transfers.get(id);
            return row !== undefined && authorId(createdBy, unsentOf(row), null, viewerId) === viewerId;
        },
        liveEntry: (id) => entryOf(live(entries.get(id))),
        liveTransfer: (id) => transferOf(live(transfers.get(id))),
        purchaseOf: (installmentId) => {
            const plan = plans.get(installments.get(installmentId)?.planId ?? "");
            return plan === undefined ? null : entryOf(live(entries.get(plan.transactionId)));
        },
    };
    const isOthers = (id: string) => deletesOthers(ledger, id);
    return {
        deletesOthers: isOthers,
        holdsOthers: ({ carrier }, now) => carrier !== null && carrier.date > now && isOthers(carrier.localId),
        takesOthers: (rows) =>
            rows.some((row) => {
                if (!("deletedAt" in row) || row.deletedAt === null) {
                    return false;
                }
                if (row.table === "transactions") {
                    const entry = ledger.liveEntry(row.localId);
                    return entry !== null && isPartOfOthers(ledger, entry);
                }
                if (row.table === "transfers") {
                    const transfer = ledger.liveTransfer(row.localId);
                    return transfer !== null && isTransferOfOthers(ledger, transfer);
                }
                return row.table === "installmentPlans" && isOthers(row.fields.transactionId);
            }),
    };
}

const joined = new WeakMap<Books, { ownership: EntryOwnership; viewerId: string | null }>();

/** Everything may go in a ledger of one's own, and while the profiles load: the server has the last word. */
export function useEntryOwnership(): EntryOwnership {
    const { books } = useDashboard().ledger;
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const { data } = useQuery(profilesQuery);
    const profileId = loaded?.profileId ?? null;
    if (profileId === null || !data || activeProfileOf(profilesOf(data), profileId) !== null) {
        return ALL_MINE;
    }
    const viewerId = loaded?.userId ?? null;
    const kept = joined.get(books);
    if (kept?.viewerId === viewerId) {
        return kept.ownership;
    }
    const ownership = ownershipIn(books, viewerId);
    joined.set(books, { ownership, viewerId });
    return ownership;
}
