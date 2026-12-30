import { readOccurrencePeriod } from "./occurrence";

/** Null when the server has not stamped it: what the ledger's owner added before sharing, or a row not sent yet. */
interface Stamped {
    createdBy: string | null;
    id: string;
}

export interface StampedEntry extends Stamped {
    feeForId: string | null;
    installmentId: string | null;
    occurrencePeriod: string | null;
    transferId: string | null;
}

export interface StampedTransfer extends Stamped {
    splitForId: string | null;
}

/** Reads one row by id. `live` ones leave out what was deleted. */
export interface AddedByLedger {
    entry: (id: string) => StampedEntry | null;
    isMine: (row: Stamped) => boolean;
    liveEntry: (id: string) => StampedEntry | null;
    liveTransfer: (id: string) => StampedTransfer | null;
    /** The purchase an installment pays for. */
    purchaseOf: (installmentId: string) => StampedEntry | null;
}

// The server stops at the same count (`SERIES_HOPS` in memberDelete.ts), as two rows could name each other.
const SERIES_HOPS = 24;

/**
 * Whether someone else added the entry. Whoever logged the first charge of a series added all of it: a later one is
 * stamped with the account of the phone that opened first that day. Mirrors `authorOf` in memberDelete.ts.
 */
export function isOthersEntry(ledger: AddedByLedger, entry: StampedEntry): boolean {
    let first = entry;
    for (let hop = 0; hop < SERIES_HOPS; hop += 1) {
        const from = readOccurrencePeriod(first.occurrencePeriod)?.root;
        const earlier = from === undefined || from === first.id ? null : ledger.entry(from);
        if (earlier === null) {
            break;
        }
        first = earlier;
    }
    return !ledger.isMine(first);
}

/** Whether the entry, or the one it is a fee of, is someone else's. */
export function isPartOfOthers(ledger: AddedByLedger, entry: StampedEntry): boolean {
    if (entry.feeForId !== null) {
        return isOthersEntry(ledger, ledger.liveEntry(entry.feeForId) ?? entry);
    }
    if (entry.transferId !== null) {
        const transfer = ledger.liveTransfer(entry.transferId);
        return transfer === null ? isOthersEntry(ledger, entry) : isTransferOfOthers(ledger, transfer);
    }
    const purchase = entry.installmentId === null ? null : ledger.purchaseOf(entry.installmentId);
    return isOthersEntry(ledger, purchase ?? entry);
}

/** A split expense's loans belong to the expense. */
export function isTransferOfOthers(ledger: AddedByLedger, transfer: StampedTransfer): boolean {
    const expense = transfer.splitForId === null ? null : ledger.liveEntry(transfer.splitForId);
    return expense === null ? !ledger.isMine(transfer) : isOthersEntry(ledger, expense);
}

/**
 * Whether deleting this one row takes an entry someone else added. Taking a fee, a share or an installment off an
 * entry that stays is an edit, and anyone in the profile may edit.
 */
export function deletesOthers(ledger: AddedByLedger, id: string): boolean {
    const entry = ledger.liveEntry(id);
    // The delete of a transfer's fee takes the transfer with it.
    const transfer = ledger.liveTransfer(entry?.transferId ?? id);
    if (transfer !== null) {
        return transfer.splitForId === null && !ledger.isMine(transfer);
    }
    return entry !== null && entry.feeForId === null && entry.installmentId === null && isOthersEntry(ledger, entry);
}
