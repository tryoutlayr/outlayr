import type { PushRow } from "@outlayr/backend/confect/sync";
import { createTransaction } from "@tanstack/react-db";
import type { DbClient } from "@tanstack/react-db";

import { isErasedSince, isErasing, lastErasure, subscribeMarks } from "./erasure-mark";
import { ledgerCollections, ledgerSync, openTable, showMeta } from "./ledger-db";
import { profileOf, pushRows } from "./ledger-write";
import { limitTriggerOf, openPaywall } from "./paywall-trigger";
import { reconnected } from "./sync-status";
import {
    dropUnsent,
    keepUnsent,
    onUnsentStop,
    readUnsent,
    unsentKeys,
    unsentPrefix,
    unsentWritesStopped,
} from "./unsent";
import type { Unsent } from "./unsent";

interface ShownRow {
    deletedAt: number | null;
    updatedAt: number;
}

interface ShownRows {
    has: (key: string) => boolean;
    insert: (row: ShownRow) => void;
    update: (key: string, change: (draft: ShownRow) => void) => void;
}

const COLLECTED = {
    accounts: ledgerCollections.accounts,
    budgetPlans: ledgerCollections.budgetPlans,
    budgets: ledgerCollections.budgets,
    categories: ledgerCollections.categories,
    installmentAllocations: ledgerCollections.installmentAllocations,
    installmentPlans: ledgerCollections.installmentPlans,
    installments: ledgerCollections.installments,
    mainBudget: ledgerCollections.mainBudget,
    outsideMoves: ledgerCollections.outsideMoves,
    outsidePayments: ledgerCollections.outsidePayments,
    savingsGoals: ledgerCollections.savingsGoals,
    tags: ledgerCollections.tags,
    transactionAttachments: ledgerCollections.transactionAttachments,
    transactionSplits: ledgerCollections.transactionSplits,
    transactionTags: ledgerCollections.transactionTags,
    transactions: ledgerCollections.transactions,
    transfers: ledgerCollections.transfers,
};

type ShownTable = keyof typeof COLLECTED;

export type CommitRow = Extract<PushRow, { table: ShownTable }>;

export type CommitOutcome =
    | { status: "saved"; superseded?: number }
    | { status: "undone" }
    | { error: Error; status: "failed" };

export interface LedgerCommit {
    add: (rows: readonly PushRow[]) => boolean;
    flush: () => Promise<CommitOutcome>;
    settled: Promise<CommitOutcome>;
    undo: () => boolean;
}

export interface PendingCommits {
    failed: number;
    held: number;
    sending: number;
}

type Phase = keyof PendingCommits;

export interface LedgerCommitter {
    commit: (rows: readonly PushRow[], policy?: { holdMs: number }) => LedgerCommit;
    /** Forgets these refused changes, except one that is on its way again, from this tab or another. */
    discard: (keys: readonly string[]) => Promise<void>;
    flushAll: () => Promise<boolean>;
    getSnapshot: () => PendingCommits;
    /** The stored changes the server refused, those on their way again too, until it takes them. */
    refused: () => string[];
    replayable: () => number;
    /** Sends what a closed tab or a lost connection left behind, and answers how each of those ended. */
    resume: () => Promise<CommitOutcome[]>;
    /** As resume(), with what the server refused before. */
    retry: () => Promise<CommitOutcome[]>;
    subscribe: (listener: () => void) => () => void;
}

const isShown = (row: PushRow): row is CommitRow => Object.hasOwn(COLLECTED, row.table);

const shownRows = (db: DbClient, table: ShownTable) =>
    // SAFETY: the tables differ only in `fields`, and a row carries the fields of the table it names.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- no one row type spans these collections.
    openTable(db, COLLECTED[table] as typeof ledgerCollections.accounts) as unknown as ShownRows;

function showRow(db: DbClient, row: CommitRow) {
    const rows = shownRows(db, row.table);
    const shown = { ...row.fields, deletedAt: row.deletedAt, restoredAt: row.restoredAt, updatedAt: row.updatedAt };
    if (rows.has(row.localId)) {
        rows.update(row.localId, (draft) => {
            Object.assign(draft, shown);
        });
        return;
    }
    const inserted = {
        ...shown,
        _creationTime: row.updatedAt,
        _id: row.localId,
        deviceId: "",
        localId: row.localId,
        seq: Number.MAX_SAFE_INTEGER,
        userId: "",
    };
    rows.insert(inserted);
}

const locksOf = () => (typeof navigator === "undefined" ? undefined : navigator.locks);

/** One tab at a time decides what becomes of a stored change. Without locks, tabs only see what the others stored. */
const whileHolding = (key: string, task: () => Promise<void>): Promise<void> => locksOf()?.request(key, task) ?? task();

/** Leaves a change alone that a tab is sending. */
const ifFree = async (key: string, task: () => void) => {
    await (locksOf()?.request(key, { ifAvailable: true }, (lock) => lock && task()) ?? task());
};

function failure(error: Error): CommitOutcome {
    const limit = limitTriggerOf(error);
    if (limit !== null) {
        openPaywall(limit, "refused");
    }
    return { error, status: "failed" };
}

/** The server tells by a clock that can be set back what an erase covers, so what it refused before one stays. */
const canGo = (unsent: Unsent) =>
    !unsent.refused || !isErasedSince(unsent.madeAfter ?? 0, unsent.userId, unsent.profileId ?? null);

function createCommitter(db: DbClient, userId: string | undefined): LedgerCommitter {
    let pending: PendingCommits = { failed: 0, held: 0, sending: 0 };
    const listeners = new Set<() => void>();
    const heldPushes = new Map<() => void, () => void>();
    const inFlight = new Set<Promise<CommitOutcome>>();
    const sendingKeys = new Set<string>();
    /** Rows this page made after an erase, while it still shows what went. */
    const madeSince = new Set<string>();
    const replaying = new Set<Promise<CommitOutcome | null>>();
    /** What the person asked for again. It can be waiting for its turn already, from resume(). */
    const asked = new Set<string>();
    let stopHeld: (() => void) | undefined;
    let watchingPageHide = false;

    const notify = () => {
        for (const listener of listeners) {
            listener();
        }
    };

    /** Reserving a key hides it from replayable(), so the bar re-reads the count. */
    const reserve = (key: string) => {
        sendingKeys.add(key);
        notify();
    };

    const move = (from: Phase | null, to: Phase | null) => {
        pending = { ...pending };
        if (from) {
            pending[from] -= 1;
        }
        if (to) {
            pending[to] += 1;
        }
        notify();
    };

    const matchesReplay = (unsent: Unsent | null, profileId: string | null): unsent is Unsent =>
        unsent !== null &&
        unsent.userId === userId &&
        (unsent.profileId ?? null) === profileId &&
        Array.isArray(unsent.rows);

    const stored = () => {
        const profileId = profileOf(db);
        return (userId === undefined ? [] : unsentKeys(profileId)).flatMap((key) => {
            const unsent = readUnsent(key);
            return matchesReplay(unsent, profileId) && canGo(unsent) ? [{ key, refused: unsent.refused }] : [];
        });
    };

    const cancelHeld = () => {
        for (const undo of heldPushes.values()) {
            undo();
        }
    };

    const hold = (flush: () => void, undo: () => void) => {
        heldPushes.set(flush, undo);
        if (typeof window === "undefined") {
            return;
        }
        stopHeld ??= onUnsentStop(cancelHeld);
        if (!watchingPageHide) {
            watchingPageHide = true;
            window.addEventListener("pagehide", () => {
                for (const each of heldPushes.keys()) {
                    each();
                }
            });
        }
    };

    const start = (
        initial: readonly PushRow[],
        holdMs: number | undefined,
        key = `${unsentPrefix(profileOf(db))}${crypto.randomUUID()}`,
        allowed?: Promise<void>
    ): LedgerCommit => {
        const rows = [...initial];
        const madeAfter = userId === undefined ? 0 : lastErasure(userId);
        // Written after an erase the page has yet to start over for, and not an edit of something the erase took.
        const isNew = (more: readonly PushRow[]) => {
            const made = more.filter(isShown);
            if (
                !isErasing() ||
                made.some(({ localId, table }) => !madeSince.has(localId) && shownRows(db, table).has(localId))
            ) {
                return false;
            }
            for (const { localId } of made) {
                madeSince.add(localId);
            }
            return true;
        };
        let outlivesErase = isNew(rows);
        let sent: Promise<void> | undefined;
        let outcome: Promise<CommitOutcome> | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const unsent = () => ({ madeAfter, profileId: profileOf(db), rows, userId: userId ?? "" }) satisfies Unsent;
        /** A replay stays stored for the next Retry. A new save does only when the page is about to start over. */
        const refuse = () => {
            const left = allowed ? readUnsent(key) : outlivesErase && unsent();
            if (left) {
                keepUnsent(key, JSON.stringify({ ...left, refused: true } satisfies Unsent));
            } else {
                dropUnsent(key);
            }
            sendingKeys.delete(key);
        };

        let superseded = 0;
        const send = async () => {
            let pushedSeq = 0;
            try {
                await pushRows(
                    db,
                    rows,
                    (_count, seq, lost) => {
                        pushedSeq = seq;
                        superseded = lost;
                    },
                    userId === undefined ? {} : { accountId: userId }
                );
            } catch (error) {
                // Batches the server accepted before the failure must be in the ledger before the optimistic rows
                // roll back, or a caller reading the ledger (Undo) misses rows that did land.
                await ledgerSync(db).reached(pushedSeq);
                refuse();
                throw error;
            }
            sendingKeys.delete(key);
            dropUnsent(key);
            await ledgerSync(db).reached(pushedSeq);
        };
        const transaction = createTransaction({ autoCommit: false, mutationFn: () => sent ?? Promise.resolve() });
        const show = (shown: readonly PushRow[]) => {
            transaction.mutate(() => {
                for (const row of shown) {
                    if (row.table === "appMeta") {
                        showMeta(db, { key: row.localId, updatedAt: row.updatedAt, value: row.fields.value });
                    } else if (isShown(row)) {
                        showRow(db, row);
                    }
                }
            });
        };

        const push = async (): Promise<CommitOutcome> => {
            if (transaction.state !== "pending") {
                refuse();
                move("sending", "failed");
                return failure(new Error("A failed commit on the same rows rolled this one back"));
            }
            if (userId !== undefined) {
                if (!allowed) {
                    keepUnsent(key, JSON.stringify(unsent()));
                }
                reserve(key);
            }
            sent = send();
            try {
                await transaction.commit();
                await sent;
                move("sending", null);
                return superseded > 0 ? { status: "saved", superseded } : { status: "saved" };
            } catch (error) {
                move("sending", "failed");
                return failure(error instanceof Error ? error : new Error(String(error)));
            }
        };

        const giveUp = (): CommitOutcome => {
            sendingKeys.delete(key);
            move("sending", null);
            if (transaction.state === "pending") {
                transaction.rollback();
            }
            return { status: "undone" };
        };

        const run = async () => {
            if (unsentWritesStopped()) {
                return giveUp();
            }
            if (!allowed) {
                return push();
            }
            reserve(key);
            try {
                await allowed;
            } catch {
                return giveUp();
            }
            if (unsentWritesStopped()) {
                return giveUp();
            }
            return push();
        };

        const leaveHold = () => {
            clearTimeout(timer);
            heldPushes.delete(flush);
            if (heldPushes.size === 0) {
                stopHeld?.();
                stopHeld = undefined;
            }
        };

        let settle: ((ended: Promise<CommitOutcome>) => void) | undefined;
        const settled = new Promise<CommitOutcome>((resolve) => {
            settle = resolve;
        });
        inFlight.add(settled);
        void settled.then(() => inFlight.delete(settled));

        function flush() {
            if (!outcome) {
                leaveHold();
                move(holdMs === undefined ? null : "held", "sending");
                outcome = run();
                settle?.(outcome);
            }
            return settled;
        }

        const undo = () => {
            if (outcome) {
                return false;
            }
            leaveHold();
            move("held", null);
            outcome = Promise.resolve({ status: "undone" });
            settle?.(outcome);
            if (transaction.state === "pending") {
                transaction.rollback();
            }
            return true;
        };

        show(rows);
        if (holdMs === undefined) {
            void flush();
        } else {
            move(null, "held");
            hold(flush, undo);
            timer = setTimeout(flush, holdMs);
        }

        return {
            add: (more) => {
                if (outcome || transaction.state !== "pending") {
                    return false;
                }
                outlivesErase &&= isNew(more);
                rows.push(...more);
                show(more);
                return true;
            },
            flush,
            settled,
            undo,
        };
    };

    /** Answers null when the change could not go by its turn: another tab sent, dropped or was refused it. */
    const replay = (key: string, { rows }: Unsent): Promise<CommitOutcome | null> => {
        let isGone = false;
        const turn = Promise.withResolvers<undefined>();
        const { settled } = start(rows, undefined, key, turn.promise);
        const take = async () => {
            await whileHolding(key, async () => {
                await ledgerSync(db).synced();
                // Here and not only as it is sent: an erase can take the change while the socket is down.
                await reconnected();
                const unsent = readUnsent(key);
                if (unsent && canGo(unsent) && (!unsent.refused || asked.has(key))) {
                    turn.resolve(undefined);
                    await settled;
                    return;
                }
                isGone = true;
                turn.reject(new Error("The change is gone, or waits to be asked for"));
            });
        };
        void take().catch(turn.reject);
        return settled.then((outcome) => {
            asked.delete(key);
            return isGone ? null : outcome;
        });
    };

    const replayAll = async (withRefused: boolean) => {
        const profileId = profileOf(db);
        const held: CommitOutcome[] = [];
        for (const key of userId === undefined ? [] : unsentKeys(profileId)) {
            const unsent = readUnsent(key);
            if (withRefused) {
                asked.add(key);
            }
            if (sendingKeys.has(key)) {
                continue;
            }
            if (!matchesReplay(unsent, profileId)) {
                dropUnsent(key);
            } else if (canGo(unsent)) {
                if (withRefused || !unsent.refused) {
                    const settled = replay(key, unsent);
                    replaying.add(settled);
                    void settled.then(() => replaying.delete(settled));
                }
            } else if (isErasing()) {
                held.push({ error: new Error("Waits for the erase to be dealt with"), status: "failed" });
            } else {
                dropUnsent(key);
            }
        }
        // Those of an earlier call too: whoever asks again waits for them, not only for what is new.
        const outcomes = await Promise.all(replaying);
        return [...held, ...outcomes.filter((outcome) => outcome !== null)];
    };

    return {
        commit: (rows, policy) => start(rows, policy?.holdMs),
        discard: async (keys) => {
            await Promise.all(
                keys.filter((key) => !sendingKeys.has(key)).map((key) => ifFree(key, () => dropUnsent(key)))
            );
            notify();
        },
        flushAll: async () => {
            for (const flush of heldPushes.keys()) {
                flush();
            }
            const outcomes: CommitOutcome[] = [];
            while (inFlight.size > 0) {
                // oxlint-disable-next-line no-await-in-loop -- a retry can start while an earlier commit settles.
                outcomes.push(...(await Promise.all(inFlight)));
            }
            return outcomes.every((outcome) => outcome.status !== "failed");
        },
        getSnapshot: () => pending,
        refused: () => stored().flatMap(({ key, refused }) => (refused ? [key] : [])),
        // Counts what retry() would send, so the bar offers Retry only when it can do something.
        replayable: () => stored().filter(({ key }) => !sendingKeys.has(key)).length,
        resume: () => replayAll(false),
        retry: () => replayAll(true),
        subscribe: (listener) => {
            listeners.add(listener);
            // Another tab can add or clear stored commits, legacy keys included.
            // Snapshots are compared, so unrelated keys cost one re-read.
            const onStorage = () => listener();
            const stopMarks = subscribeMarks(listener);
            if (typeof window !== "undefined") {
                window.addEventListener("storage", onStorage);
            }
            return () => {
                listeners.delete(listener);
                stopMarks();
                if (typeof window !== "undefined") {
                    window.removeEventListener("storage", onStorage);
                }
            };
        },
    };
}

const committers = new WeakMap<DbClient, Map<string | undefined, LedgerCommitter>>();

export function ledgerCommitter(db: DbClient, userId: string | undefined): LedgerCommitter {
    const byUser = committers.get(db) ?? new Map<string | undefined, LedgerCommitter>();
    committers.set(db, byUser);
    const committer = byUser.get(userId) ?? createCommitter(db, userId);
    byUser.set(userId, committer);
    return committer;
}
