import type { Document } from "@confect/server";
import { ERASED_DATE, ERASED_BY } from "@outlayr/money/erase";
import {
    FREE_ACCOUNTS,
    FREE_BUDGETS,
    FREE_CURRENCIES,
    FREE_INSTALLMENT_APPS,
    FREE_PROFILES,
    freeLimitUsage,
} from "@outlayr/money/free-limits";
import { utcDayStart } from "@outlayr/money/ledger-zone";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { isNumber } from "effect/Predicate";

import type { MutationCtx as ConvexMutationCtx, QueryCtx as ConvexQueryCtx } from "../convex/_generated/server";
import type { Docs, TransactionsDoc } from "./_generated/docs";
import type { Id } from "./_generated/id";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import appMetaTable from "./_generated/tables/appMeta";
import budgetsTable from "./_generated/tables/budgets";
import convertedPaymentsTable from "./_generated/tables/convertedPayments";
import profileMembersTable from "./_generated/tables/profileMembers";
import profilesTable from "./_generated/tables/profiles";
import syncStateTable from "./_generated/tables/syncState";
import transactionsTable from "./_generated/tables/transactions";
import dataErasureSpec from "./dataErasure.spec";
import { optionalUserId, requireUserId } from "./lib/auth";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { compactRows, expandRows } from "./lib/compactSync";
import { dieAsConvexError } from "./lib/convexError";
import { heldBySeed, liveRows, MONEY_TABLES, openingBefore, scheduleCellRefresh } from "./lib/ledgerCells";
import type { MoneyTable, SeedHold } from "./lib/ledgerCells";
import {
    blankPush,
    blankRow,
    broughtSince,
    echoesBlank,
    erasureOf,
    everShared,
    isBlank,
    isOwed,
    letIn,
    madeFrom,
    noteClock,
    noteErasedDevices,
    outrank,
    overErased,
    refusedByErasure,
    skewOf,
    syncStateOf,
} from "./lib/ledgerErasure";
import type { Erasure } from "./lib/ledgerErasure";
import { exchangeRatesFor } from "./lib/ledgerRates";
import { completeTransactions, snapshotPage, windowTransactions } from "./lib/ledgerWindow";
import { authorOfNew, handedTo, memberDeletes } from "./lib/memberDelete";
import type { HandedBackChange } from "./lib/memberDelete";
import {
    eraseInstant,
    isErasedAt,
    isLaterBudgetErase,
    servedToMember,
    storedFromMember,
    withEra,
} from "./lib/memberErase";
import { ownsPhotoKey, photoNameFromKey } from "./lib/photoKeys";
import { dieNotProfileMember, endSharing, isReferenced, resolveLedger } from "./lib/profileLedger";
import { refsTo } from "./lib/refsTo";
import { refuseWhileDeleting, seqCounter } from "./lib/syncGuards";
import { compareVersions, era } from "./lib/syncOrder";
import { SYNCED_TABLE_HANDLES } from "./lib/syncTableHandles";
import type { SyncedHandle } from "./lib/syncTableHandles";
import { incomingWins, SYNCED_TABLES, valuationOf } from "./lib/syncTables";
import type { SyncedTable } from "./lib/syncTables";
import { readUnion, writeUnion } from "./lib/tableUnion";
import { emitEntriesFiled } from "./lib/webhookEvents";
import type { FiledEntry } from "./lib/webhookEvents";
import { noteLoggedDay } from "./referrals";
import { isPro, requirePro } from "./revenuecat";
import {
    FREE_LIMIT_KINDS,
    FreeLimitReached,
    PULL_PAGE_LIMIT,
    PULL_PAGE_MAX,
    PUSH_BATCH_LIMIT,
    PushTooLarge,
    toWire,
    transactionPolicyTieDecision,
    versioned,
} from "./sync";
import type { FreeLimitKind, PushRow, SyncedDoc } from "./sync";
import spec from "./sync.spec";

const refs = refsTo({ dataErasure: dataErasureSpec });

const findExisting = Effect.fn("Sync.findExisting")(function* findExisting(userId: string, row: PushRow) {
    const reader = yield* DatabaseReader;
    if (row.table === "appMeta") {
        return yield* reader
            .table(appMetaTable)
            .get("by_user_and_key", userId, row.localId)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    }
    return yield* (yield* readUnion(SYNCED_TABLE_HANDLES[row.table]))
        .get("by_user_and_localId", userId, row.localId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

const writeRow = Effect.fn("Sync.writeRow")(function* writeRow<T extends SyncedTable>(
    table: T,
    existing: SyncedDoc | null,
    doc: Document.WithoutSystemFields<Docs[T]>
) {
    const rows = yield* writeUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[table]);
    yield* existing ? rows.patch(existing._id, doc) : rows.insert(doc);
});

const moneyTables = new Set<string>(MONEY_TABLES);

// Authorship is the server's: a client's value is dropped, and an editor never becomes the creator,
// not even on a row logged before the field existed. An erase keeps only what replication needs.
function createdByFor(
    written: { deletedAt: number | null; date: number },
    existing: SyncedDoc | null,
    author: string
): string | null {
    if (written.deletedAt !== null && written.date === ERASED_DATE.getTime()) {
        return null;
    }
    if (existing === null) {
        return author;
    }
    return "createdBy" in existing ? (existing.createdBy ?? null) : null;
}

const isMoneyRow = (row: PushRow): row is Extract<PushRow, { table: MoneyTable }> => moneyTables.has(row.table);

// A conversion is recorded in its own backend table, so the bank entry that named the pair can be deleted by a
// disconnect and the server still knows which ledger rows it owns. A transfer's fee also carries a transferId but
// has no row here, so a backup restore must be allowed to lift it.
const convertedTransfer = Effect.fn("Sync.convertedTransfer")(function* convertedTransfer(
    userId: string,
    localId: string
) {
    const record = yield* (yield* DatabaseReader)
        .table(convertedPaymentsTable)
        .get("by_userId_and_localId", userId, localId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    return record?.transferId ?? null;
});

// The stored tombstone is the authority: the payload is never applied, and its era is lifted past the payload's so a
// restore or a stale live copy loses on every client. The fresh seq hands the tombstone to the pushing device again.
const reEmitConvertedTombstone = Effect.fn("Sync.reEmitConvertedTombstone")(function* reEmitConvertedTombstone(
    stored: TransactionsDoc,
    transferId: string,
    incoming: { deletedAt: number | null; restoredAt?: number | null; updatedAt: number },
    stamp: { now: number; seq: number }
) {
    const incomingEra = Math.max(incoming.deletedAt ?? 0, incoming.restoredAt ?? 0);
    // Never lower the stored era: a device that already pulled a later one would reject the undo's restore.
    const storedEra = Math.max(stored.deletedAt ?? 0, stored.restoredAt ?? 0);
    yield* (yield* DatabaseWriter).table(transactionsTable).patch(stored._id, {
        deletedAt: Math.max(stamp.now, incomingEra, storedEra),
        seq: stamp.seq,
        transferId,
        updatedAt: Math.max(stored.updatedAt, incoming.updatedAt) + 1,
    });
});

const cellInstants = (row: PushRow, existing: SyncedDoc | null) =>
    isMoneyRow(row) ? [row.fields.date, ...(existing && "date" in existing ? [existing.date] : [])] : [];

// A switch: a runtime table name erases the per-table type that catches a payload drifting from tables/.
const upsert = Effect.fn("Sync.upsert")(function* upsert(
    row: PushRow,
    existing: SyncedDoc | null,
    stamp: {
        /** Who added a row this creates. */
        author: string;
        userId: string;
        deviceId: string;
        seq: number;
        since?: ReturnType<typeof letIn>;
    }
) {
    if (row.table === "appMeta") {
        const writer = yield* DatabaseWriter;
        const doc = {
            deviceId: stamp.deviceId,
            key: row.localId,
            seq: stamp.seq,
            sinceErase: stamp.since?.sinceErase,
            updatedAt: row.updatedAt,
            userId: stamp.userId,
            value: row.fields.value,
            writtenAt: stamp.since?.writtenAt,
        };
        // SAFETY: `existing` was looked up by `row.table`, which this case matched against "appMeta".
        yield* existing
            ? writer.table(appMetaTable).patch(existing._id as Id<"appMeta">, doc)
            : writer.table(appMetaTable).insert(doc);
        return;
    }

    const envelope = {
        deletedAt: row.deletedAt,
        deviceId: stamp.deviceId,
        localId: row.localId,
        restoredAt: row.restoredAt ?? null,
        seq: stamp.seq,
        sinceErase: stamp.since?.sinceErase,
        updatedAt: row.updatedAt,
        userId: stamp.userId,
        writtenAt: stamp.since?.writtenAt,
    };

    const { fields, table } = row;

    switch (table) {
        case "categories": {
            return yield* writeRow("categories", existing, { ...envelope, ...fields });
        }
        case "transactions": {
            return yield* writeRow("transactions", existing, {
                ...envelope,
                ...fields,
                createdBy: createdByFor({ date: fields.date, deletedAt: row.deletedAt }, existing, stamp.author),
            });
        }
        case "budgets": {
            return yield* writeRow("budgets", existing, { ...envelope, ...fields });
        }
        case "mainBudget": {
            return yield* writeRow("mainBudget", existing, { ...envelope, ...fields });
        }
        case "budgetPlans": {
            return yield* writeRow("budgetPlans", existing, { ...envelope, ...fields });
        }
        case "tags": {
            return yield* writeRow("tags", existing, { ...envelope, ...fields });
        }
        case "transactionTags": {
            return yield* writeRow("transactionTags", existing, { ...envelope, ...fields });
        }
        case "transactionAttachments": {
            return yield* writeRow("transactionAttachments", existing, { ...envelope, ...fields });
        }
        case "transactionPhotos": {
            return yield* writeRow("transactionPhotos", existing, { ...envelope, ...fields });
        }
        case "transactionSplits": {
            return yield* writeRow("transactionSplits", existing, { ...envelope, ...fields });
        }
        case "accounts": {
            return yield* writeRow("accounts", existing, { ...envelope, ...fields });
        }
        case "transfers": {
            return yield* writeRow("transfers", existing, {
                ...envelope,
                ...fields,
                createdBy: createdByFor({ date: fields.date, deletedAt: row.deletedAt }, existing, stamp.author),
            });
        }
        case "installmentPlans": {
            return yield* writeRow("installmentPlans", existing, { ...envelope, ...fields });
        }
        case "installments": {
            return yield* writeRow("installments", existing, { ...envelope, ...fields });
        }
        case "outsidePayments": {
            return yield* writeRow("outsidePayments", existing, { ...envelope, ...fields });
        }
        case "installmentAllocations": {
            return yield* writeRow("installmentAllocations", existing, { ...envelope, ...fields });
        }
        case "outsideMoves": {
            return yield* writeRow("outsideMoves", existing, { ...envelope, ...fields });
        }
        case "profiles": {
            return yield* writeRow("profiles", existing, { ...envelope, ...fields });
        }
        case "savingsGoals": {
            // An older client omits `exchangeRate` but values a moved target at the edit date, so the stale rate is
            // cleared. A rename leaves the target alone and keeps the precise rate.
            // SAFETY: this branch is reached only for `savingsGoals`, whose fields declare both targets.
            const priced = existing as { targetAmount?: number; targetAmountUsd?: number | null } | null;
            const targetMoved =
                priced == null ||
                priced.targetAmount !== fields.targetAmount ||
                priced.targetAmountUsd !== fields.targetAmountUsd;
            const rateless = !("exchangeRate" in fields) && fields.targetAmountUsd != null && targetMoved;
            return yield* writeRow("savingsGoals", existing, {
                ...envelope,
                ...fields,
                ...(rateless && { exchangeRate: null }),
            });
        }
        default: {
            return yield* Effect.die(new ConvexError(`Unknown sync table: ${String(table)}`));
        }
    }
});

// A row names another person's photo only where its ledger already does, so only the uploader brings a photo into a
// ledger and a shared ledger's references are safe to read by.
const withoutForeignPhoto = Effect.fn("Sync.withoutForeignPhoto")(function* withoutForeignPhoto<Row extends PushRow>(
    accountId: string,
    ledgerKey: string,
    row: Row
) {
    const key = "imageKey" in row.fields ? row.fields.imageKey : null;
    if (key === null || photoNameFromKey(key) === null || ownsPhotoKey(accountId, key)) {
        return row;
    }
    if (yield* isReferenced(ledgerKey, key)) {
        return row;
    }
    // SAFETY: only `imageKey` changes, to null, which every table that has the field accepts.
    return { ...row, fields: { ...row.fields, imageKey: null } } as Row;
});

interface PushArgs {
    readonly broughtAt?: number;
    readonly deviceId: string;
    readonly profileId?: string;
    readonly rows: readonly PushRow[];
    readonly sentAt?: number;
}

const FREE_LIMITS = {
    accounts: FREE_ACCOUNTS,
    budgets: FREE_BUDGETS,
    currencies: FREE_CURRENCIES,
    installmentApps: FREE_INSTALLMENT_APPS,
    profiles: FREE_PROFILES,
} satisfies Readonly<Record<FreeLimitKind, number>>;

interface FreeLimitCounts {
    readonly accounts: number;
    readonly budgets: number;
    readonly currencies: number;
    readonly installmentApps: number;
    readonly profiles: number;
}

const liveCount = (rows: readonly { deletedAt: number | null }[]) =>
    rows.filter((row) => row.deletedAt === null).length;

// Only live rows take a slot, and the account counts come from the same helper the native caps use.
const freeLimitCounts = Effect.fn("Sync.freeLimitCounts")(function* freeLimitCounts(userId: string) {
    const reader = yield* DatabaseReader;
    const [accounts, budgets, profiles] = yield* Effect.all(
        [
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(budgetsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(profilesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const live = accounts.filter((row) => row.deletedAt === null);
    return {
        ...freeLimitUsage(live),
        budgets: liveCount(budgets),
        profiles: liveCount(profiles),
    };
});

// A lapsed Pro ledger may already sit over a cap: it may edit and delete, so only a rise past the cap refuses.
const exceededLimit = (before: FreeLimitCounts, after: FreeLimitCounts): FreeLimitKind | null =>
    FREE_LIMIT_KINDS.find((kind) => after[kind] > FREE_LIMITS[kind] && after[kind] > before[kind]) ?? null;

const guardFreeLimits = Effect.fn("Sync.guardFreeLimits")(function* guardFreeLimits(
    userId: string,
    before: FreeLimitCounts | null
) {
    if (before === null) {
        return;
    }
    const limit = exceededLimit(before, yield* freeLimitCounts(userId));
    if (limit !== null) {
        return yield* new FreeLimitReached({ limit });
    }
});

// A loser that read the winner before writing (a clock behind it) never reads it again, so a winner that outranks
// it outright takes a fresh seq. A tie is left alone: in-place repairs tie, and a device re-reads its own kept tie
// (writePulledRows), so handing a tie back would only trade the repair back and forth.
type Verdict = "accept" | "skip" | { winner: SyncedDoc; newer: boolean; change?: HandedBackChange };

function pushVerdict(row: PushRow, existing: SyncedDoc | null, candidate: Parameters<typeof incomingWins>[0]): Verdict {
    if (existing === null) {
        return "accept";
    }
    // Older phone builds cannot store a goal with no deadline, so they tombstone it with a zero date on pull.
    if (row.table === "savingsGoals" && row.deletedAt !== null && row.fields.targetDate === 0) {
        return "skip";
    }
    const policyTieDecision = transactionPolicyTieDecision(row, existing);
    if (policyTieDecision !== null) {
        return policyTieDecision === "incoming" ? "accept" : { winner: existing, newer: false };
    }
    const stored = versioned(existing);
    if (incomingWins(candidate, stored)) {
        return "accept";
    }
    return compareVersions(stored, candidate) > 0 ? { winner: existing, newer: true } : "skip";
}

const watchErase = (member: Docs["profileMembers"] | null) => ({
    /** Whether this push has already handed part of an erase back. */
    handedBack: false,
    member,
    refused: member?.refusedErase,
});

// Erasing a shared ledger is its owner's call, so a member's erase hands the stored rows back. It is skipped, never an
// error: a batch that fails stays queued and stops that phone's sync.
function shareVerdict(
    verdict: Verdict,
    erase: ReturnType<typeof watchErase>,
    { existing, pushed, row, seq }: { existing: SyncedDoc | null; pushed: PushRow; row: PushRow; seq: number }
): Verdict {
    if (erase.member === null) {
        return verdict;
    }
    const at = eraseInstant(row);
    // The owner's own erase, sent back by a member's phone, matches the stored tombstone.
    if (at !== null && at !== erase.refused?.at && at !== (existing && versioned(existing).deletedAt)) {
        erase.refused = { created: 0, eras: [], seq: 0, ...erase.refused, at };
    }
    const { refused } = erase;
    if (verdict !== "accept" || refused === undefined) {
        return verdict;
    }
    if (!isErasedAt(row, refused.at) && !(erase.handedBack && isLaterBudgetErase(row, refused.at))) {
        return verdict;
    }
    erase.handedBack = true;
    // Never stored: another phone may still send its own copy of the row, as two phones log one recurring charge.
    if (existing === null) {
        return "skip";
    }
    erase.refused = {
        at: refused.at,
        created: Math.max(refused.created, existing._creationTime),
        eras: withEra(refused.eras, era(pushed) + 1),
        seq,
    };
    return { newer: false, winner: existing };
}

const saveRefusedErase = Effect.fn("Sync.saveRefusedErase")(function* saveRefusedErase({
    member,
    refused,
}: ReturnType<typeof watchErase>) {
    if (member !== null && refused !== member.refusedErase) {
        yield* (yield* DatabaseWriter).table(profileMembersTable).patch(member._id, { refusedErase: refused });
    }
});

const reEmitWinner = Effect.fn("Sync.reEmitWinner")(function* reEmitWinner(
    table: SyncedTable,
    { change, winner }: Exclude<Verdict, string>,
    seq: number
) {
    yield* (yield* writeUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[table])).patch(winner._id, { ...change, seq });
    return "date" in winner && moneyTables.has(table) ? [winner.date] : [];
});

// A profile the server first hears of after an erase was already covered by it, unless it is shared.
const erasureFor = Effect.fn("Sync.erasureFor")(function* erasureFor(
    accountId: string,
    ledger: { readonly joined: boolean; readonly key: string },
    profileId: string | undefined
) {
    const state = yield* syncStateOf(ledger.key);
    const own = state === null ? null : erasureOf(state);
    if (own !== null || profileId === undefined || ledger.joined) {
        return own;
    }
    const personal = yield* syncStateOf(accountId);
    return personal === null || personal.erasedAt === undefined || (yield* everShared(profileId))
        ? null
        : { at: personal.erasedAt, clocks: undefined };
});

// A refused row's photo may have arrived with it, after the erase went through the others.
const dropPhotoOf = Effect.fn("Sync.dropPhotoOf")(function* dropPhotoOf(accountId: string, row: PushRow) {
    const key = "imageKey" in row.fields ? row.fields.imageKey : null;
    if (key !== null && ownsPhotoKey(accountId, key)) {
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.dataErasure.releasePhotos, {
            keys: [key],
            userId: accountId,
        });
    }
});

const BUDGET_TABLES = new Set<SyncedTable>([
    "transactions",
    "transactionSplits",
    "budgets",
    "mainBudget",
    "categories",
]);

/**
 * Lets a row through, or keeps it out when it was there before the person erased everything. A row is always weighed
 * against what the erase leaves of it, so it takes the stored one first if it has not come to it yet.
 */
const erasureGate = Effect.fn("Sync.erasureGate")(function* erasureGate(
    accountId: string,
    ledger: { readonly joined: boolean; readonly key: string },
    args: PushArgs,
    counter: Effect.Success<ReturnType<typeof seqCounter>>,
    now: number
) {
    const { deviceId, sentAt } = args;
    const { erasedDevices } = counter;
    const erasure = yield* erasureFor(accountId, ledger, args.profileId);
    const skew = sentAt === undefined ? skewOf(counter.clocks, deviceId) : now - sentAt;
    /** A phone that had not heard goes on charging the schedules it still has, each time as a new entry. */
    const isMadeFromErased = Effect.fn("Sync.isMadeFromErased")(function* isMadeFromErased(
        held: Erasure,
        row: PushRow
    ) {
        let source = madeFrom(row, args.rows);
        // Bounded, for two rows that name each other.
        for (let left = args.rows.length; source !== null && left > 0; left -= 1) {
            const stored = yield* findExisting(ledger.key, source);
            if (stored !== null) {
                return isBlank(stored) || isOwed(held, stored);
            }
            source = madeFrom(source, args.rows);
        }
        return false;
    });
    return {
        admit: Effect.fn("Sync.admit")(function* admit(row: PushRow, seq: number) {
            const isShared = row.table === "profiles" && (yield* everShared(row.localId));
            if (erasure === null || isShared) {
                return { moved: [], row, seq };
            }
            const { at } = erasure;
            const moved: number[] = [];
            let next = seq;
            let existing = yield* findExisting(ledger.key, row);
            if (existing !== null && isOwed(erasure, existing)) {
                yield* noteErasedDevices(ledger.key, new Set([existing.deviceId]));
                yield* blankRow(row.table, existing, { at, seq: next });
                moved.push(...cellInstants(row, existing));
                next += 1;
                existing = yield* findExisting(ledger.key, row);
            }
            if (echoesBlank(row, existing)) {
                return { moved, row: null, seq: next };
            }
            const brought = broughtSince(at, args, { erasedDevices, skew }, row, existing);
            const isRefused =
                refusedByErasure(at, row, existing, { brought, skew }) ||
                (existing === null && !brought && (yield* isMadeFromErased(erasure, row)));
            if (!isRefused) {
                const since = letIn(erasure, row, {
                    broughtAt: brought ? args.broughtAt : undefined,
                    now,
                    skew,
                });
                return { moved, row: overErased(row, existing, { at, now }), seq: next, since };
            }
            yield* existing === null
                ? upsert(blankPush(row, at), null, {
                      author: accountId,
                      deviceId: ERASED_BY,
                      seq: next,
                      userId: ledger.key,
                  })
                : outrank(existing, row, { erasure, now, seq: next });
            yield* dropPhotoOf(accountId, row);
            return { moved: [...moved, ...cellInstants(row, existing)], row: null, seq: next + 1 };
        }),
        noteClock: sentAt === undefined ? Effect.void : noteClock(ledger.key, deviceId, skew),
    };
});

const pushFor = Effect.fn("Sync.pushFor")(function* pushFor(ctx: ConvexMutationCtx, accountId: string, args: PushArgs) {
    const ledger = yield* resolveLedger(accountId, args.profileId);
    // Profiles stay Pro, and a joined one rides on its owner's entitlement; the personal ledger syncs on every plan.
    if (args.profileId !== undefined) {
        yield* requirePro(ctx, ledger.ownerId);
    }
    yield* refuseWhileDeleting(accountId);
    if (ledger.joined) {
        yield* refuseWhileDeleting(ledger.ownerId);
    }

    if (args.rows.length > PUSH_BATCH_LIMIT) {
        return yield* new PushTooLarge({ limit: PUSH_BATCH_LIMIT, rows: args.rows.length });
    }

    const userId = ledger.key;
    const capped = args.profileId === undefined && !(yield* isPro(ctx, ledger.ownerId));
    const before = capped ? yield* freeLimitCounts(userId) : null;
    const now = yield* Clock.currentTimeMillis;
    const counter = yield* seqCounter(userId);
    const gate = yield* erasureGate(accountId, ledger, args, counter, now);
    let { nextSeq } = counter;
    let accepted = 0;
    let skipped = 0;
    const superseded = new Set<string>();
    let loggedEntry = false;
    let budgetTouched = false;
    const filed = new Map<string, FiledEntry>();
    const movedCells: number[] = [];
    const reEmittedWinners = new Set<string>();
    const reEmittedConverted = new Map<string, number>();
    const erase = watchErase(ledger.member);
    const deletes = yield* memberDeletes(ledger, args.rows, (row) => findExisting(userId, row));

    // Rows are applied in order: `seq` is handed out one per accepted row, and two rows for the same localId
    // in one batch require the second lookup to observe the first row's upsert.
    for (const sent of args.rows) {
        const admitted = yield* gate.admit(sent, nextSeq);
        movedCells.push(...admitted.moved);
        nextSeq = admitted.seq;
        if (admitted.row === null) {
            skipped += 1;
            continue;
        }
        const pushed = yield* withoutForeignPhoto(accountId, userId, admitted.row);
        // Before every other rule: a converted original belongs to the server, so no payload (live, edit or
        // tombstone) may overwrite or lift it. The stored tombstone is re-emitted once per batch, even when
        // the payload would have lost, because the pushing device's cursor has to see it again.
        if (pushed.table === "transactions") {
            const transferId = yield* convertedTransfer(userId, pushed.localId);
            if (transferId !== null) {
                const stored = yield* (yield* DatabaseReader)
                    .table(transactionsTable)
                    .get("by_user_and_localId", userId, pushed.localId)
                    .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
                if (stored !== null) {
                    // A repeat in the same batch keeps its seq but may still lift the era.
                    const seq = reEmittedConverted.get(pushed.localId) ?? nextSeq;
                    yield* reEmitConvertedTombstone(stored, transferId, pushed, { now, seq });
                    if (seq === nextSeq) {
                        nextSeq += 1;
                        reEmittedConverted.set(pushed.localId, seq);
                    }
                }
                skipped += 1;
                continue;
            }
        }
        const existing = yield* findExisting(userId, pushed);
        const row = storedFromMember(pushed, existing, ledger.member);
        const candidate = {
            deletedAt: row.deletedAt,
            deviceId: args.deviceId,
            restoredAt: "restoredAt" in row ? row.restoredAt : undefined,
            updatedAt: row.updatedAt,
            valuation: "amountUsd" in row.fields ? valuationOf(row.fields) : undefined,
        };
        const shared = shareVerdict(pushVerdict(row, existing, candidate), erase, {
            existing,
            pushed,
            row,
            seq: nextSeq,
        });
        const verdict =
            shared === "accept" ? yield* deletes.weigh(row, existing, { sent: pushed, seq: nextSeq }) : shared;
        if (verdict !== "accept") {
            if (verdict !== "skip") {
                if (verdict.newer) {
                    superseded.add(
                        `${row.table}:${row.localId}:${era(candidate)}:${candidate.deletedAt !== null}:${candidate.updatedAt}`
                    );
                }
                const key = `${row.table}:${row.localId}`;
                if (!reEmittedWinners.has(key)) {
                    movedCells.push(...(yield* reEmitWinner(row.table, verdict, nextSeq)));
                    nextSeq += 1;
                    reEmittedWinners.add(key);
                }
            }
            skipped += 1;
            continue;
        }

        yield* upsert(row, existing, {
            author: yield* authorOfNew(ledger, accountId, { existing, row }, args.rows),
            deviceId: args.deviceId,
            seq: nextSeq,
            since: admitted.since,
            userId,
        });
        movedCells.push(...cellInstants(row, existing));
        nextSeq += 1;
        accepted += 1;
        if (BUDGET_TABLES.has(row.table)) {
            budgetTouched = true;
        }
        if (row.table === "profiles" && row.deletedAt !== null && args.profileId === undefined) {
            yield* endSharing(accountId, row.localId, now);
        }
        if (row.table === "transactions" && row.deletedAt === null) {
            // A later row for an entry filed earlier in this batch replaces it, so the event shows what
            // was kept.
            if (existing === null || filed.has(row.localId)) {
                filed.set(row.localId, { ...row.fields, localId: row.localId, updatedAt: row.updatedAt });
            }
            if (existing === null) {
                loggedEntry = true;
            }
        } else if (row.table === "transactions") {
            filed.delete(row.localId);
        }
    }

    yield* guardFreeLimits(userId, before);
    yield* saveRefusedErase(erase);
    const back = yield* deletes.bringBack(nextSeq);
    movedCells.push(...back.moved);
    nextSeq = back.seq;
    yield* deletes.save();

    const changesMapping = args.rows.some((row) => row.table === "accounts" || row.table === "installmentPlans");
    yield* counter.advanceTo(nextSeq, changesMapping ? undefined : movedCells);
    if (nextSeq > counter.nextSeq) {
        yield* gate.noteClock;
    }
    yield* scheduleCellRefresh(userId, counter.cells, movedCells);
    if (loggedEntry) {
        yield* noteLoggedDay(accountId);
    }
    yield* emitEntriesFiled(userId, [...filed.values()], now);
    if (budgetTouched) {
        yield* scheduleBudgetAlertCheck(userId);
    }

    return { accepted, nextSeq, skipped, superseded: superseded.size };
});

// The device branches on the code and the limit, never on the prose.
const rejectFreeLimit = ({ limit }: FreeLimitReached) =>
    Effect.die(new ConvexError({ code: "FREE_LIMIT_REACHED", limit }));

const push = FunctionImpl.make(
    spec,
    "push",
    Effect.fn("Sync.push")(
        function* push(args) {
            const ctx = yield* MutationCtx;
            const accountId = yield* requireUserId(ctx);
            return yield* pushFor(ctx, accountId, args);
        },
        Effect.catchTags({
            AccountDeleting: dieAsConvexError,
            FreeLimitReached: rejectFreeLimit,
            NotProfileMember: dieNotProfileMember,
            ProRequired: dieAsConvexError,
            PushTooLarge: dieAsConvexError,
            Unauthenticated: dieAsConvexError,
        }),
        Effect.orDie
    )
);

// A dead session answers null, and so does one of another account than the rows are from, so the device keeps its queue
// instead of reading the refusal as an accepted push.
const pushV2 = FunctionImpl.make(
    spec,
    "pushV2",
    Effect.fn("Sync.pushV2")(
        function* pushV2({ accountId: sender, ...args }) {
            const ctx = yield* MutationCtx;
            const accountId = yield* optionalUserId(ctx);
            if (accountId === null || (sender !== undefined && sender !== accountId)) {
                return null;
            }
            return yield* pushFor(ctx, accountId, args);
        },
        Effect.catchTags({
            AccountDeleting: dieAsConvexError,
            FreeLimitReached: rejectFreeLimit,
            NotProfileMember: dieNotProfileMember,
            ProRequired: dieAsConvexError,
            PushTooLarge: dieAsConvexError,
        }),
        Effect.orDie
    )
);

// How many seq ranges a page reads before one unbounded read finishes it.
const PULL_SEQ_SPANS = 6;

const readSeqRange = Effect.fn("Sync.readSeqRange")(function* readSeqRange(
    table: SyncedTable,
    userId: string,
    range: { after: number; through: number | null; take: number },
    seeded: SeedHold | undefined,
    bulk: boolean,
    projected: ReturnType<typeof toWire>[] | null
) {
    if (projected && table === "transactions") {
        return projected
            .filter((row) => row.seq > range.after && (range.through === null || row.seq <= range.through))
            .slice(0, range.take)
            .map((row) => {
                const { date, recurringType } = row.fields;
                const held =
                    seeded !== undefined &&
                    heldBySeed(seeded, table, {
                        seq: row.seq,
                        deletedAt: row.deletedAt,
                        ...(isNumber(date) && { date }),
                        ...(isNumber(recurringType) && { recurringType }),
                    });
                return { created: 0, handedBack: undefined, held, row };
            });
    }
    // Replicated columns already use their stored representation. toWire still selects the public fields.
    const { db } = yield* QueryCtx;
    const between = () =>
        db.query(table).withIndex("by_user_and_seq", (q) => {
            const from = q.eq("userId", userId).gt("seq", range.after);
            return range.through === null ? from : from.lte("seq", range.through);
        });
    const docs = yield* Effect.promise(async () => {
        // Convex allows one paginate call per query. A partial page must never advance past unseen rows.
        if (bulk) {
            const page = await between().paginate({ cursor: null, numItems: range.take });
            if (page.pageStatus !== "SplitRequired" && (page.isDone || page.page.length === range.take)) {
                return page.page;
            }
        }
        return between().take(range.take);
    });
    // The predicate needs the stored doc's date, so it is decided here rather than on the wire row.
    return docs.map((doc) => ({
        created: doc._creationTime,
        handedBack: "handedBack" in doc ? doc.handedBack : undefined,
        held: seeded !== undefined && heldBySeed(seeded, table, doc),
        row: toWire(table, doc),
    }));
});

interface PullSinceArgs {
    readonly compact?: boolean | 2;
    readonly cursor: number;
    readonly limit?: number;
    readonly profileId?: string;
    readonly seeded?: SeedHold;
    readonly tables?: readonly SyncedTable[];
    readonly useStateHead?: boolean;
}

const pullSinceFor = Effect.fn("Sync.pullSinceFor")(function* pullSinceFor(
    ctx: ConvexQueryCtx,
    accountId: string,
    args: PullSinceArgs,
    knownHead?: number
) {
    const ledger = yield* resolveLedger(accountId, args.profileId);
    // Only a profile is Pro; the personal ledger pulls on every plan.
    if (args.profileId !== undefined) {
        yield* requirePro(ctx, ledger.ownerId);
    }
    const userId = ledger.key;
    const refused = ledger.member?.refusedErase;
    const limit = Math.min(Math.max(Math.trunc(args.limit ?? PULL_PAGE_LIMIT), 1), PULL_PAGE_MAX);
    const tables: readonly SyncedTable[] = args.tables ?? SYNCED_TABLES;

    // One counter stamps every table, so a range `need` wide costs about `need` reads; capping each table at `need`
    // keeps truncation safe. Pages are in seq order, not foreign-key order, so the applier runs with foreign keys off.
    // A `tables` walk's cursor cannot vouch for the tables it omits.
    const transactions = tables.indexOf("transactions");
    const transactionsState =
        args.profileId === undefined && transactions !== -1
            ? yield* Effect.promise(() => completeTransactions(ctx, userId, args.cursor))
            : null;
    // The counter read keeps a caught-up subscription live even when it reads no rows.
    const stateHead = args.useStateHead ? transactionsState?.head : undefined;
    if (stateHead !== undefined && stateHead <= args.cursor) {
        return { cursor: args.cursor, hasMore: false, rows: [] };
    }
    const snapshot = transactionsState?.snapshot;
    // One sequence stamps every table. When the whole log fits, keep transactions packed through to the client.
    const direct =
        snapshot &&
        args.compact &&
        args.cursor === 0 &&
        snapshot.through < limit &&
        new Set(tables).size === tables.length
            ? snapshotPage(snapshot.packed, args.seeded)
            : null;
    const projected = snapshot && !direct ? expandRows(snapshot.packed) : null;
    const rows: Effect.Success<ReturnType<typeof readSeqRange>> = [];
    let after = args.cursor;
    let span = limit;
    // The verified head bounds every table, even when returning ordinary rows.
    const head = knownHead ?? stateHead ?? snapshot?.through;
    let bounded = tables.length > 1 && (head === undefined || head - args.cursor > limit);
    for (let step = 0; ; step += 1) {
        const need = limit - rows.length;
        const through = bounded && step < PULL_SEQ_SPANS ? after + span : null;
        const range = { after, take: need, through };
        const pages = yield* Effect.all(
            tables.map((table, index) =>
                direct && index === transactions
                    ? Effect.succeed([])
                    : readSeqRange(table, userId, range, args.seeded, step === 0 && index === transactions, projected)
            ),
            { concurrency: "unbounded" }
        );
        const merged = pages.flat().sort((a, b) => a.row.seq - b.row.seq);
        rows.push(...merged.slice(0, need));
        if (through === null || merged.length >= need) {
            const last = rows.at(-1)?.row;
            return {
                // The cursor is the last scanned row's seq even when every scanned row was dropped; otherwise a
                // page that skips everything never advances and the client loops.
                cursor: Math.max(last?.seq ?? args.cursor, direct?.cursor ?? args.cursor),
                ...(direct && { blocks: direct.blocks }),
                hasMore: merged.length >= need,
                rows: rows.flatMap((entry) => {
                    if (entry.held) {
                        return [];
                    }
                    const row = refused ? servedToMember(entry, refused, args.cursor) : entry.row;
                    return [
                        handedTo(
                            row,
                            entry.handedBack?.find((one) => one.memberId === accountId),
                            args.cursor
                        ),
                    ];
                }),
            };
        }
        // An empty range is the head of the log or a wide gap; the unbounded read answers either.
        bounded = merged.length > 0;
        after = through;
        // Sized by the density seen so far, the next range holds about the rows still missing.
        span = Math.ceil(((limit - rows.length) * (after - args.cursor)) / Math.max(rows.length, 1));
    }
});

const pullSince = FunctionImpl.make(
    spec,
    "pullSince",
    Effect.fn("Sync.pullSince")(
        function* pullSince(args) {
            const ctx = yield* QueryCtx;
            const accountId = yield* requireUserId(ctx);
            return yield* pullSinceFor(ctx, accountId, args);
        },
        Effect.catchTags({
            NotProfileMember: dieNotProfileMember,
            ProRequired: dieAsConvexError,
            Unauthenticated: dieAsConvexError,
        }),
        Effect.orDie
    )
);

/**
 * When the erase that took this profile was, or one it can be older than: until its row gets here only the phone knows
 * when it was made. Nothing for one that is or was shared, or whose row says it stays.
 */
const profileErasedAt = Effect.fn("Sync.profileErasedAt")(function* profileErasedAt(
    accountId: string,
    profileId: string
) {
    const erasedAt = (yield* syncStateOf(accountId))?.erasedAt;
    if (erasedAt === undefined) {
        return;
    }
    const row = yield* (yield* DatabaseReader)
        .table(profilesTable)
        .get("by_user_and_localId", accountId, profileId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    const isKept = row === null ? yield* everShared(profileId) : row.deletedAt === null || row.name !== "";
    return isKept ? undefined : erasedAt;
});

// A dead session answers null, never an empty page a device would read as having nothing left to pull.
const pullSinceV2 = FunctionImpl.make(
    spec,
    "pullSinceV2",
    Effect.fn("Sync.pullSinceV2")(
        function* pullSinceV2(args) {
            const ctx = yield* QueryCtx;
            const accountId = yield* optionalUserId(ctx);
            if (accountId === null) {
                return null;
            }
            const page = yield* pullSinceFor(ctx, accountId, { ...args, useStateHead: true });
            const erasedAt =
                args.profileId === undefined
                    ? (yield* syncStateOf(accountId))?.erasedAt
                    : yield* profileErasedAt(accountId, args.profileId);
            return {
                cursor: page.cursor,
                hasMore: page.hasMore,
                ...compactRows(page.rows, args.compact, page.blocks),
                ...(erasedAt !== undefined && { erasedAt }),
            };
        },
        Effect.catchTags({
            NotProfileMember: dieNotProfileMember,
            ProRequired: dieAsConvexError,
        }),
        Effect.orDie
    )
);

const recentFor = Effect.fn("Sync.recentFor")(function* recentFor(
    ctx: ConvexQueryCtx,
    userId: string,
    state: Docs["syncState"] | null,
    args: { accounts?: boolean; compact?: boolean; home?: boolean; since: number; tables: readonly SyncedTable[] },
    personal: boolean
) {
    const reader = yield* DatabaseReader;
    const since = utcDayStart(args.since);
    const opening = yield* openingBefore(userId, since, state, args.accounts);
    if (opening === null) {
        return null;
    }
    const recent = yield* liveRows(userId, since, Number.POSITIVE_INFINITY);
    const [whole, outsideMoves, outsidePayments, transactions, transfers, recurring] = yield* Effect.all(
        [
            Effect.all(
                args.tables
                    .filter((table) => !moneyTables.has(table))
                    .map((table) =>
                        readUnion(SYNCED_TABLE_HANDLES[table]).pipe(
                            Effect.flatMap((rows) =>
                                rows.index("by_user_and_seq", (q) => q.eq("userId", userId)).collect()
                            ),
                            Effect.map((docs) => docs.map((doc) => toWire(table, doc)))
                        )
                    ),
                { concurrency: "unbounded" }
            ),
            recent.outsideMoves.collect(),
            recent.outsidePayments.collect(),
            Effect.promise(() =>
                windowTransactions(
                    ctx,
                    userId,
                    since,
                    (state?.nextSeq ?? 1) - 1,
                    personal,
                    args.compact === true,
                    args.home && !args.accounts
                )
            ),
            recent.transfers.collect(),
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_recurringType", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).gt("recurringType", RECURRING_TYPE.none)
                )
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const entries = new Map(
        [...recurring.map((doc) => toWire("transactions", doc)), ...transactions.rows].map((row) => [row.localId, row])
    );
    const tables = whole.flat();
    const summary = transactions.history;
    // Use one cutoff across all money tables. A second leg or a different display currency needs the normal page.
    const history =
        summary &&
        outsideMoves.length === 0 &&
        outsidePayments.length === 0 &&
        transfers.length === 0 &&
        opening.cells.every((cell) => cell.currencyCode === summary.currency) &&
        tables.every((row) => {
            if (row.table === "appMeta" && row.localId === "currency") {
                return (row.fields.value ?? "USD") === summary.currency;
            }
            if (row.table === "accounts" && row.deletedAt === null) {
                return row.fields.currency === summary.currency;
            }
            return row.table !== "budgets" || row.deletedAt !== null || !row.fields.rollover;
        })
            ? summary
            : undefined;
    const from = history?.until ?? since;
    return {
        ...(history && { history }),
        opening: opening.cells,
        ...(transactions.prepare && { prepareWindow: true }),
        ...(args.accounts && { noEarlierTransfers: opening.noEarlierTransfers }),
        ...compactRows(
            [
                ...tables,
                ...outsideMoves.map((doc) => toWire("outsideMoves", doc)),
                ...outsidePayments.map((doc) => toWire("outsidePayments", doc)),
                ...entries.values(),
                ...transfers.map((doc) => toWire("transfers", doc)),
            ].sort((a, b) => a.seq - b.seq),
            args.compact,
            transactions.blocks?.(from)
        ),
        since: from,
        through: (state?.nextSeq ?? 1) - 1,
    };
});

// One authenticated read snapshot for the personal dashboard. Shared ledgers still resolve membership separately.
const bootstrap = FunctionImpl.make(
    spec,
    "bootstrap",
    Effect.fn("Sync.bootstrap")(function* bootstrap(args) {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalUserId(ctx);
        if (userId === null) {
            return null;
        }
        const reader = yield* DatabaseReader;
        const state = yield* reader
            .table(syncStateTable)
            .get("by_user", userId)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
        const through = (state?.nextSeq ?? 1) - 1;
        const [profiles, rates] = yield* Effect.all(
            [
                pullSinceFor(ctx, userId, { cursor: 0, tables: ["profiles"], limit: PULL_PAGE_MAX }),
                exchangeRatesFor(userId),
            ],
            { concurrency: "unbounded" }
        );
        const answer = {
            profiles: { cursor: profiles.cursor, hasMore: profiles.hasMore, rows: profiles.rows },
            rates,
            through,
        };
        if (state && args.ifThrough === through) {
            return answer;
        }
        if (args.since !== undefined) {
            const recent = yield* recentFor(ctx, userId, state, { ...args, since: args.since, compact: true }, true);
            if (recent || !args.fallbackTables || args.ifThrough !== undefined) {
                return { ...answer, recent };
            }
        }
        // A first visit may need a complete page while the opening builds. Its table set includes transaction tags.
        const page = yield* pullSinceFor(
            ctx,
            userId,
            {
                cursor: args.ifThrough !== undefined && args.ifThrough < through ? args.ifThrough : 0,
                tables: args.since === undefined ? args.tables : args.fallbackTables,
                limit: PULL_PAGE_MAX,
                compact: true,
            },
            state ? through : undefined
        );
        return {
            ...answer,
            ...(args.since !== undefined && { recent: null }),
            whole: { cursor: page.cursor, hasMore: page.hasMore, ...compactRows(page.rows, true, page.blocks) },
        };
    }, Effect.orDie)
);

const pullRecent = FunctionImpl.make(
    spec,
    "pullRecent",
    Effect.fn("Sync.pullRecent")(
        function* pullRecent(args) {
            const ctx = yield* QueryCtx;
            const reader = yield* DatabaseReader;
            const accountId = yield* requireUserId(ctx);
            const ledger = yield* resolveLedger(accountId, args.profileId);
            // Same rule as a pull: profiles are Pro, the personal ledger is free to read.
            if (args.profileId !== undefined) {
                yield* requirePro(ctx, ledger.ownerId);
            }
            const userId = ledger.key;
            // Same snapshot as the rows below, so every seq up to `through` is already in this answer.
            const state = yield* reader
                .table(syncStateTable)
                .get("by_user", userId)
                .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
            return yield* recentFor(ctx, userId, state, args, args.profileId === undefined);
        },
        Effect.catchTags({
            NotProfileMember: dieNotProfileMember,
            ProRequired: dieAsConvexError,
            Unauthenticated: dieAsConvexError,
        }),
        Effect.orDie
    )
);

const currentSeq = FunctionImpl.make(
    spec,
    "currentSeq",
    Effect.fn("Sync.currentSeq")(function* currentSeq(args) {
        const ctx = yield* QueryCtx;
        const reader = yield* DatabaseReader;
        const accountId = yield* optionalUserId(ctx);
        if (accountId === null) {
            return 0;
        }
        const ledger = yield* resolveLedger(accountId, args.profileId).pipe(
            Effect.catchTags({ NotProfileMember: () => Effect.succeed(null) })
        );
        if (ledger === null) {
            return 0;
        }
        const state = yield* reader
            .table(syncStateTable)
            .get("by_user", ledger.key)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
        return state?.nextSeq ?? 0;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(push),
    Layer.provide(pushV2),
    Layer.provide(pullSince),
    Layer.provide(pullSinceV2),
    Layer.provide(pullRecent),
    Layer.provide(bootstrap),
    Layer.provide(currentSeq),
    GroupImpl.finalize
);
