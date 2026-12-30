import type { DocumentDecodeError } from "@confect/server/Document";
import { occurrenceId, readOccurrencePeriod } from "@outlayr/money/occurrence";
import * as Effect from "effect/Effect";

import type { Docs, ProfileMembersDoc, TransactionsDoc, TransfersDoc } from "../_generated/docs";
import { DatabaseReader, DatabaseWriter } from "../_generated/services";
import installmentPlansTable from "../_generated/tables/installmentPlans";
import installmentsTable from "../_generated/tables/installments";
import profileMembersTable from "../_generated/tables/profileMembers";
import transactionsTable from "../_generated/tables/transactions";
import transfersTable from "../_generated/tables/transfers";
import { versioned } from "../sync";
import type { PushRow, SyncedDoc } from "../sync";
import { ERA_ON_PHONES, eraseInstant, withEra } from "./memberErase";
import { era } from "./syncOrder";
import { SYNCED_TABLE_HANDLES } from "./syncTableHandles";
import type { HandedBack, SyncedTable } from "./syncTables";
import { readUnion, writeUnion } from "./tableUnion";

interface Entry {
    readonly table: "transactions";
    readonly doc: TransactionsDoc;
}
type Root = Entry | { readonly table: "transfers"; readonly doc: TransfersDoc };

// The membership row stays small however often a member deletes. A phone sends a delete again within a sync or two.
const KEPT_DELETES = 50;

// A schedule edited often starts a new series each time, and two rows could name each other.
const SERIES_HOPS = 24;

// Every push of a long delete looks for its parts again, and one that read too much would fail and stop the sync.
const PARTS_READ = 1000;

const nullOnMissing = { GetByIndexFailure: () => Effect.succeed(null) };

const entryIn = Effect.fn("MemberDelete.entryIn")(function* entryIn(key: string, id: string) {
    return yield* (yield* DatabaseReader)
        .table(transactionsTable)
        .get("by_user_and_localId", key, id)
        .pipe(Effect.catchTags(nullOnMissing));
});

const transferIn = Effect.fn("MemberDelete.transferIn")(function* transferIn(key: string, id: string) {
    return yield* (yield* DatabaseReader)
        .table(transfersTable)
        .get("by_user_and_localId", key, id)
        .pipe(Effect.catchTags(nullOnMissing));
});

const purchaseOf = Effect.fn("MemberDelete.purchaseOf")(function* purchaseOf(key: string, planId: string) {
    const plan = yield* (yield* DatabaseReader)
        .table(installmentPlansTable)
        .get("by_user_and_localId", key, planId)
        .pipe(Effect.catchTags(nullOnMissing));
    return plan === null ? null : yield* entryIn(key, plan.transactionId);
});

const asEntry = (doc: TransactionsDoc | null): Root | null => doc && { doc, table: "transactions" };

const transferRoot = Effect.fn("MemberDelete.transferRoot")(function* transferRoot(key: string, doc: TransfersDoc) {
    const split = doc.splitForId == null ? null : yield* entryIn(key, doc.splitForId);
    return asEntry(split) ?? ({ doc, table: "transfers" } satisfies Root);
});

/** The entry or transfer a stored row is part of, itself when it stands alone, null when the table has no authors. */
const rootOf = Effect.fn("MemberDelete.rootOf")(function* rootOf(
    key: string,
    table: PushRow["table"],
    existing: SyncedDoc
): Effect.fn.Return<Root | null, DocumentDecodeError, DatabaseReader> {
    switch (table) {
        case "transactions": {
            // SAFETY: `existing` was looked up by `table`, which this case matched.
            const doc = existing as TransactionsDoc;
            if (doc.feeForId != null) {
                return asEntry((yield* entryIn(key, doc.feeForId)) ?? doc);
            }
            if (doc.transferId != null) {
                const transfer = yield* transferIn(key, doc.transferId);
                return transfer === null ? asEntry(doc) : yield* transferRoot(key, transfer);
            }
            if (doc.installmentId != null) {
                const installment = yield* (yield* DatabaseReader)
                    .table(installmentsTable)
                    .get("by_user_and_localId", key, doc.installmentId)
                    .pipe(Effect.catchTags(nullOnMissing));
                return asEntry((installment && (yield* purchaseOf(key, installment.planId))) ?? doc);
            }
            return asEntry(doc);
        }
        case "transfers": {
            // SAFETY: `existing` was looked up by `table`, which this case matched.
            return yield* transferRoot(key, existing as TransfersDoc);
        }
        case "installmentPlans": {
            // SAFETY: `existing` was looked up by `table`, which this case matched.
            const { transactionId } = existing as Docs["installmentPlans"];
            return asEntry(yield* entryIn(key, transactionId));
        }
        case "installmentAllocations":
        case "installments":
        case "outsidePayments": {
            // SAFETY: `existing` was looked up by `table`, one of these three.
            const { planId } = existing as Docs["installmentAllocations" | "installments" | "outsidePayments"];
            return asEntry(yield* purchaseOf(key, planId));
        }
        default: {
            return null;
        }
    }
});

/** The entry this row is deleted along with. A payment stands alone, but deleting the purchase takes it too. */
const goesWith = Effect.fn("MemberDelete.goesWith")(function* goesWith(
    key: string,
    table: PushRow["table"],
    existing: SyncedDoc
) {
    const root = yield* rootOf(key, table, existing);
    if (root === null || root.doc.localId !== ("localId" in existing ? existing.localId : null)) {
        return root;
    }
    const planId = root.table === "transfers" ? root.doc.installmentPlanId : null;
    return planId == null ? null : asEntry(yield* purchaseOf(key, planId));
});

// The two groups differ only in the index that finds what was deleted at an instant.
const DATED = ["transactions", "transfers", "outsidePayments"] as const;
const PLANNED = ["installments", "installmentPlans", "installmentAllocations"] as const;

type PartTable = (typeof DATED | typeof PLANNED)[number];

const isDated = (table: PartTable): table is (typeof DATED)[number] => DATED.some((one) => one === table);

const goneAt = Effect.fn("MemberDelete.goneAt")(function* goneAt(key: string, table: PartTable, at: number) {
    if (isDated(table)) {
        return yield* (yield* readUnion(SYNCED_TABLE_HANDLES[table]))
            .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", key).eq("deletedAt", at))
            .take(PARTS_READ);
    }
    return yield* (yield* readUnion(SYNCED_TABLE_HANDLES[table]))
        .index("by_user_and_deletedAt", (q) => q.eq("userId", key).eq("deletedAt", at))
        .take(PARTS_READ);
});

/**
 * Whoever logged the first charge of a series added all of it: a later charge is written by the first phone to open
 * that day, and carries that account. No author reads as the owner's, as entries from before the stamp are.
 */
const authorOf = Effect.fn("MemberDelete.authorOf")(function* authorOf(key: string, root: Root, ownerId: string) {
    if (root.table === "transfers") {
        return root.doc.createdBy ?? ownerId;
    }
    let first = root.doc;
    for (let hop = 0; hop < SERIES_HOPS; hop += 1) {
        const from = readOccurrencePeriod(first.occurrencePeriod)?.root;
        const earlier = from === undefined || from === first.localId ? null : yield* entryIn(key, from);
        if (earlier === null) {
            break;
        }
        first = earlier;
    }
    return first.createdBy ?? ownerId;
});

type EntryRow = Extract<PushRow, { table: "transactions" }>;
type TransferRow = Extract<PushRow, { table: "transfers" }>;

const isEntryRow = (row: PushRow): row is EntryRow => row.table === "transactions";

/** Unlinking a loan payment, or undoing the link, leaves an expense that says nothing about the transfer it was. */
const wasTransfer = (row: PushRow, { fields }: TransferRow) =>
    isEntryRow(row) &&
    row.deletedAt === null &&
    !row.fields.income &&
    row.fields.accountId === fields.fromAccountId &&
    row.fields.date === fields.date &&
    row.fields.currency === fields.fromCurrency &&
    row.fields.note === fields.note &&
    row.fields.amount >= fields.fromAmount;

/** A device moves a schedule on after its charges, so the charge before is in the same push. */
const chargeBefore = (row: EntryRow, pushed: readonly PushRow[]) =>
    row.fields.onceRecurring
        ? pushed.find(
              (other) =>
                  isEntryRow(other) &&
                  other.fields.onceRecurring &&
                  other.fields.date < row.fields.date &&
                  other.fields.amount === row.fields.amount &&
                  other.fields.note === row.fields.note &&
                  other.localId !== row.localId &&
                  occurrenceId(other.localId, new Date(row.fields.date)) === row.localId
          )
        : undefined;

/** Who added a row new to a shared ledger: the author of what it was made from, else whoever sent it. */
export const authorOfNew = Effect.fn("MemberDelete.authorOfNew")(function* authorOfNew(
    { key, ownerId }: { readonly key: string; readonly ownerId: string },
    accountId: string,
    { existing, row }: { readonly existing: SyncedDoc | null; readonly row: PushRow },
    pushed: readonly PushRow[]
) {
    if (existing !== null || key === accountId) {
        return accountId;
    }
    if (row.table === "transfers") {
        // Linking a payment to a loan turns the entry into a transfer, and the entry's tombstone names it.
        const linked = pushed.find(
            (other) => isEntryRow(other) && other.deletedAt !== null && other.fields.transferId === row.localId
        );
        const entry = linked && (yield* entryIn(key, linked.localId));
        return entry ? yield* authorOf(key, { doc: entry, table: "transactions" }, ownerId) : accountId;
    }
    if (!isEntryRow(row)) {
        return accountId;
    }
    const { feeForId, occurrencePeriod } = row.fields;
    const parentId = feeForId ?? readOccurrencePeriod(occurrencePeriod)?.root ?? chargeBefore(row, pushed)?.localId;
    const parent = parentId === undefined ? null : yield* entryIn(key, parentId);
    if (parent !== null) {
        return yield* authorOf(key, { doc: parent, table: "transactions" }, ownerId);
    }
    const unlinked = pushed.find(
        (other) => other.table === "transfers" && other.deletedAt !== null && wasTransfer(row, other)
    );
    const transfer = unlinked && (yield* transferIn(key, unlinked.localId));
    return transfer ? (transfer.createdBy ?? ownerId) : accountId;
});

const eraSent = (row: PushRow) => ("deletedAt" in row ? era(row) : 0);

const goesAt = (row: PushRow, at: number) => "deletedAt" in row && row.deletedAt === at;

const HOLDS_ENTRIES = new Set<PushRow["table"]>(["accounts", "categories"]);

/** What a row handed back is stored with. */
export interface HandedBackChange {
    handedBack: HandedBack;
    installmentPlanId?: null;
    recurringType?: number;
    updatedAt?: number;
}

interface Ledger {
    readonly key: string;
    readonly member: ProfileMembersDoc | null;
    readonly ownerId: string;
}

/**
 * A member deletes only what they added. Anything else they delete is skipped and handed back, never an error: a batch
 * that fails stays queued and stops that phone's sync. docs/internals/convex-sync.md §3.6 has the rules.
 */
export const memberDeletes = Effect.fn("MemberDelete.watch")(function* memberDeletes(
    { key, member, ownerId }: Ledger,
    pushed: readonly PushRow[],
    find: (row: PushRow) => Effect.Effect<SyncedDoc | null, DocumentDecodeError, DatabaseReader>
) {
    const me = member?.memberId;
    const kept = member?.refusedDeletes ?? [];
    const refused = new Map(kept.map((one) => [one.at, one.whole]));
    const erased = new Set([member?.refusedErase?.at, ...pushed.map(eraseInstant)]);
    const authors = new Map<string, string>();
    /** The instants this push hands something back for. */
    const hit = new Set<number>();

    const isForeign = Effect.fn("MemberDelete.isForeign")(function* isForeign(root: Root) {
        const known = authors.get(root.doc.localId);
        const author = known ?? (yield* authorOf(key, root, ownerId));
        authors.set(root.doc.localId, author);
        return author !== me;
    });

    // Not a delete: the entry goes on as another row, or it was a second copy of a recurring charge.
    const isReplaced = (row: PushRow, existing: SyncedDoc) =>
        (row.table === "transfers" && pushed.some((other) => wasTransfer(other, row))) ||
        (isEntryRow(row) &&
            (row.fields.occurrencePeriod === `duplicate/${row.localId}` ||
                (row.fields.transferId != null && "transferId" in existing && existing.transferId == null)));

    /** Whether that entry was deleted at `at`, in this push or in one refused before it. */
    const wentAt = ({ doc, table }: Root, at: number) =>
        refused.has(at) ||
        pushed.some(
            (other) =>
                other.table === table && other.localId === doc.localId && goesAt(other, at) && !isReplaced(other, doc)
        );

    const isRefused = Effect.fn("MemberDelete.isRefused")(function* isRefused(row: PushRow, existing: SyncedDoc) {
        if (!("deletedAt" in row) || !("deletedAt" in existing)) {
            return false;
        }
        const at = row.deletedAt ?? row.updatedAt;
        if (refused.get(at) === true) {
            return true;
        }
        if (row.deletedAt === null || existing.deletedAt !== null || erased.has(at)) {
            return false;
        }
        const root = yield* rootOf(key, row.table, existing);
        if (root === null || isReplaced(row, existing)) {
            return false;
        }
        if (root.doc.localId === existing.localId && (yield* isForeign(root))) {
            return true;
        }
        // Taken off an entry that stays, a fee, a share or an installment is an edit, and anyone may edit.
        const entry = yield* goesWith(key, row.table, existing);
        return entry !== null && entry.doc.deletedAt === null && wentAt(entry, at) && (yield* isForeign(entry));
    });

    // Deleting an account or a category is one act: if it takes someone else's entry, none of it stands.
    for (const holder of member === null ? [] : pushed) {
        if (!HOLDS_ENTRIES.has(holder.table) || !("deletedAt" in holder) || holder.deletedAt === null) {
            continue;
        }
        const at = holder.deletedAt;
        const stored = yield* find(holder);
        if (stored === null || versioned(stored).deletedAt !== null || erased.has(at)) {
            continue;
        }
        let takes = refused.has(at);
        for (const row of pushed) {
            if (takes) {
                break;
            }
            if (row.table === holder.table || !goesAt(row, at)) {
                continue;
            }
            const existing = yield* find(row);
            const root =
                existing === null || versioned(existing).deletedAt !== null
                    ? null
                    : yield* rootOf(key, row.table, existing);
            takes = root !== null && root.doc.deletedAt === null && (yield* isForeign(root));
        }
        if (takes) {
            refused.set(at, true);
        }
    }

    /** The next charge the delete already logged goes on with the schedule, or it would be charged twice. */
    const handedOn = (existing: SyncedDoc) => {
        if (!("recurringType" in existing) || existing.recurringType === 0) {
            return {};
        }
        const next = pushed.find(
            (other) =>
                isEntryRow(other) &&
                other.deletedAt === null &&
                other.fields.recurringType > 0 &&
                other.localId === occurrenceId(existing.localId, new Date(other.fields.date))
        );
        return next === undefined
            ? {}
            : { recurringType: 0, updatedAt: Math.max(existing.updatedAt + 1, next.updatedAt) };
    };

    return {
        /** Takes the row, or hands the stored one back. */
        weigh: Effect.fn("MemberDelete.weigh")(function* weigh(
            row: PushRow,
            existing: SyncedDoc | null,
            /** The row as the phone holds it, whose era the one handed back has to beat. */
            { sent, seq }: { sent: PushRow; seq: number }
        ) {
            if (me === undefined || existing === null || !("deletedAt" in row) || !(yield* isRefused(row, existing))) {
                return "accept";
            }
            const at = row.deletedAt ?? row.updatedAt;
            refused.set(at, refused.get(at) ?? false);
            hit.add(at);
            const before = "handedBack" in existing ? (existing.handedBack ?? []) : [];
            const mine = before.find((one) => one.memberId === me);
            const handedBack = [
                ...before.filter((one) => one.memberId !== me),
                { eras: withEra(mine?.eras ?? [], Math.max(at, eraSent(sent)) + 1), memberId: me, seq },
            ];
            const planId = row.table === "transfers" ? row.fields.installmentPlanId : null;
            const purchase = planId == null ? null : asEntry(yield* purchaseOf(key, planId));
            // Their purchase goes and someone else's payment on it stays, as a plain transfer: that money did move.
            const isLeftOver =
                refused.get(at) !== true && purchase !== null && wentAt(purchase, at) && !(yield* isForeign(purchase));
            const change: HandedBackChange = {
                ...handedOn(existing),
                ...(isLeftOver && { installmentPlanId: null }),
                handedBack,
            };
            return { change, newer: false, winner: existing };
        }),
        /**
         * A share or a fee sent in a push before its entry's looked like an edit and was taken. Once the entry is
         * handed back, the instant they share says it was not. Others may have read the tombstone, so it is a restore.
         */
        bringBack: Effect.fn("MemberDelete.bringBack")(function* bringBack(from: number) {
            const moved: number[] = [];
            let seq = from;
            for (const at of hit) {
                for (const table of [...DATED, ...PLANNED]) {
                    const taken = yield* goneAt(key, table, at);
                    for (const doc of taken) {
                        const entry = yield* goesWith(key, table, doc);
                        if (entry === null || entry.doc.deletedAt !== null || !(yield* isForeign(entry))) {
                            continue;
                        }
                        const back = { deletedAt: null, restoredAt: Math.max(at, era(doc)) + 1, seq };
                        yield* (yield* writeUnion(SYNCED_TABLE_HANDLES[table])).patch(doc._id, back);
                        seq += 1;
                        moved.push(...("date" in doc ? [doc.date] : []));
                    }
                }
            }
            return { moved, seq };
        }),
        save: Effect.fn("MemberDelete.save")(function* save() {
            if (member !== null && hit.size > 0) {
                const refusedDeletes = [...refused].map(([at, whole]) => ({ at, whole })).slice(-KEPT_DELETES);
                yield* (yield* DatabaseWriter).table(profileMembersTable).patch(member._id, { refusedDeletes });
            }
        }),
    };
});

/** Reads a handed-back row as that member's phone needs it: past every tombstone the phone may still hold. */
export function handedTo<Row extends { restoredAt: number | null; table: SyncedTable }>(
    row: Row,
    handed: HandedBack[number] | undefined,
    cursor: number
): Row {
    const last = handed?.eras.at(-1);
    if (handed === undefined || last === undefined || !(ERA_ON_PHONES[row.table] === "keeps" || cursor < handed.seq)) {
        return row;
    }
    return { ...row, restoredAt: Math.max(row.restoredAt ?? 0, last + (row.restoredAt === null ? 0 : 1)) };
}
