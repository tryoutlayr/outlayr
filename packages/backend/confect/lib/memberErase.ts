import { ERASED_DATE } from "@outlayr/money/erase";

import type { ProfileMembersDoc } from "../_generated/docs";
import { versioned } from "../sync";
import type { PushRow, SyncedDoc, toWire } from "../sync";
import type { SyncedTable } from "./syncTables";

export type RefusedErase = NonNullable<ProfileMembersDoc["refusedErase"]>;

const ZERO = ERASED_DATE.getTime();

// The membership row stays small however often a member erases.
const KEPT_ERAS = 50;

/** The latest eras a phone may still hold, the newest last. */
export const withEra = (eras: readonly number[], next: number) =>
    next > (eras.at(-1) ?? 0) ? [...eras, next].slice(-KEPT_ERAS) : eras;

/** The instant an erase stamped on all its rows. These tables show it with a zero date and amount. */
export function eraseInstant(row: PushRow): number | null {
    switch (row.table) {
        case "transactions": {
            return row.fields.date === ZERO && row.fields.amount === 0 ? row.deletedAt : null;
        }
        case "transfers": {
            return row.fields.date === ZERO && row.fields.fromAmount === 0 ? row.deletedAt : null;
        }
        case "installments": {
            return row.fields.dueDate === ZERO && row.fields.amount === 0 ? row.deletedAt : null;
        }
        case "outsideMoves":
        case "outsidePayments": {
            return row.fields.date === ZERO && row.fields.amount === 0 ? row.deletedAt : null;
        }
        default: {
            return null;
        }
    }
}

/**
 * How a member's refused erase hands each table back. "keeps": phones store `restoredAt`, so every later version has to
 * match the one that brought the row back. "forgets": phones have no `restoredAt`, and serving it past the first read
 * would overwrite an edit still waiting to be sent. Null: an erase never takes it, so it is never handed back from one.
 */
export const ERA_ON_PHONES: Record<SyncedTable, "forgets" | "keeps" | null> = {
    accounts: "forgets",
    appMeta: null,
    budgetPlans: "keeps",
    budgets: "forgets",
    categories: null,
    installmentAllocations: "keeps",
    installmentPlans: "keeps",
    installments: "keeps",
    mainBudget: "forgets",
    outsideMoves: "keeps",
    outsidePayments: "keeps",
    profiles: null,
    savingsGoals: null,
    tags: null,
    transactionAttachments: "forgets",
    transactionPhotos: "forgets",
    transactionSplits: "forgets",
    transactionTags: null,
    transactions: "keeps",
    transfers: "keeps",
};

/** The rest of an erase shows no zero date, so the shared instant is what ties it to the rows that do. */
export const isErasedAt = (row: PushRow, at: number) =>
    ERA_ON_PHONES[row.table] !== null && (row.deletedAt === at || row.updatedAt === at);

const BUDGET_TABLES = new Set<SyncedTable>(["budgetPlans", "budgets", "mainBudget"]);

/** A second erase finds no entries left to date, so only its budgets go out, behind the first erase's rows. */
export const isLaterBudgetErase = (row: PushRow, at: number) =>
    BUDGET_TABLES.has(row.table) && row.deletedAt !== null && row.deletedAt > at;

/**
 * Only the member's pulls carry the later era that beats their tombstones. A row restored before sits one past it, so
 * a restore still beats the delete it undid. Rows made after the erase keep their own.
 */
export function servedToMember(
    { created, row }: { created: number; row: ReturnType<typeof toWire> },
    refused: RefusedErase,
    cursor: number
) {
    const era = ERA_ON_PHONES[row.table];
    const lifted = created <= refused.created && (era === "keeps" || (era === "forgets" && cursor < refused.seq));
    const floor = (refused.eras.at(-1) ?? 0) + (row.restoredAt === null ? 0 : 1);
    return lifted ? { ...row, restoredAt: Math.max(row.restoredAt ?? 0, floor) } : row;
}

/** A member's edit of a handed-back row sends the lifted stamp along, and the ledger must not store it. */
export function storedFromMember<Row extends PushRow>(
    row: Row,
    existing: SyncedDoc | null,
    member: ProfileMembersDoc | null
): Row {
    const handed = existing !== null && "handedBack" in existing ? existing.handedBack : undefined;
    const eras = [
        ...(member?.refusedErase?.eras ?? []),
        ...(handed?.find((one) => one.memberId === member?.memberId)?.eras ?? []),
    ];
    if (existing === null || member === null || eras.length === 0 || !("restoredAt" in row) || row.restoredAt == null) {
        return row;
    }
    if (eras.includes(row.restoredAt)) {
        return { ...row, restoredAt: null };
    }
    const stored = versioned(existing);
    // One past an era over a stored tombstone is the member restoring it, not an edit.
    if (stored.deletedAt !== null || !eras.includes(row.restoredAt - 1)) {
        return row;
    }
    // A later stored stamp is a restore this edit has not seen, so the edit has to lose to it.
    const seen = stored.restoredAt != null && stored.restoredAt < row.restoredAt;
    return { ...row, restoredAt: seen ? stored.restoredAt : null };
}
