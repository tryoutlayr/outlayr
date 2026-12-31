import type { PushRow } from "@outlayr/backend/confect/sync";
import { createTransaction } from "@tanstack/react-db";
import type { DbClient } from "@tanstack/react-db";

import { watchErasure } from "./erasure-mark";
import { ledgerCollections, ledgerSync, openTable, showMeta } from "./ledger-db";
import { profileOf, pushRows } from "./ledger-write";
import { limitTriggerOf, openPaywall } from "./paywall-trigger";
import { unsentKeys, unsentPrefix, keepUnsent, onUnsentStop, unsentWritesStopped } from "./unsent";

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
    | { error: Error; retry: () => Promise<CommitOutcome>; status: "failed" };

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
    flushAll: () => Promise<boolean>;
    getSnapshot: () => PendingCommits;
    /** Refused changes that resume() leaves alone, since an erase heard of later may cover them. */
    heldBack: () => number;
    /** The erase left this ledger as it was, so what was held back for it can go again. */
    release: () => void;
    replayable: () => number;
    /**
     * Sends what a closed tab or a lost connection left behind, with what the server refused of it before, and answers
     * how each of those ended.
     */
    resume: () => Promise<CommitOutcome[]>;
    subscribe: (listener: () => void) => () => void;
}

interface Unsent {
    profileId: string | null;
    rows: PushRow[];
    userId: string;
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

const readUnsent = (key: string) => {
    try {
        // SAFETY: only a committer writes this prefix, as JSON of an Unsent. The server validates every row it is sent.
        return JSON.parse(localStorage.getItem(key) ?? "null") as Unsent | null;
    } catch {
        return null;
    }
};

const dropUnsent = (key: string) => {
    try {
        localStorage.removeItem(key);
    } catch {
        // Storage is off, so nothing was kept.
    }
};

function createCommitter(db: DbClient, userId: string | undefined): LedgerCommitter {
    let pending: PendingCommits = { failed: 0, held: 0, sending: 0 };
    const listeners = new Set<() => void>();
    const heldPushes = new Map<() => void, () => void>();
    const inFlight = new Set<Promise<CommitOutcome>>();
    const sendingKeys = new Set<string>();
    const replaying = new Set<Promise<CommitOutcome>>();
    // A refused replay is out of storage already, so its rows live on only in its retry.
    const refused = new Map<Extract<CommitOutcome, { status: "failed" }>, ReturnType<typeof watchErasure>>();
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

    /** Counts the stored commits resume() would replay, so the bar offers Retry only when it can do something. */
    const replayable = () => {
        if (userId === undefined) {
            return 0;
        }
        const profileId = profileOf(db);
        let count = 0;
        for (const key of unsentKeys(profileId)) {
            if (!sendingKeys.has(key) && matchesReplay(readUnsent(key), profileId)) {
                count += 1;
            }
        }
        return count;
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
        let sent: Promise<void> | undefined;
        let outcome: Promise<CommitOutcome> | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;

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
                throw error;
            } finally {
                sendingKeys.delete(key);
                dropUnsent(key);
            }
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

        const failure = (error: Error): CommitOutcome => {
            const limit = limitTriggerOf(error);
            if (limit !== null) {
                openPaywall(limit, "refused");
            }
            let retried: Promise<CommitOutcome> | undefined;
            return {
                error,
                retry: () => {
                    if (!retried) {
                        move("failed", null);
                        retried = start(rows, undefined).settled;
                    }
                    return retried;
                },
                status: "failed",
            };
        };

        const push = async (): Promise<CommitOutcome> => {
            if (transaction.state !== "pending") {
                move("sending", "failed");
                return failure(new Error("A failed commit on the same rows rolled this one back"));
            }
            if (userId !== undefined) {
                keepUnsent(key, JSON.stringify({ profileId: profileOf(db), rows, userId } satisfies Unsent));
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
                rows.push(...more);
                show(more);
                return true;
            },
            flush,
            settled,
            undo,
        };
    };

    return {
        commit: (rows, policy) => start(rows, policy?.holdMs),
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
        heldBack: () => [...refused.values()].filter((erasedSince) => erasedSince()).length,
        release: () => {
            for (const outcome of refused.keys()) {
                refused.set(outcome, watchErasure());
            }
        },
        replayable,
        resume: () => {
            const profileId = profileOf(db);
            const replay = (settled: Promise<CommitOutcome>) => {
                replaying.add(settled);
                void settled.then((outcome) => {
                    replaying.delete(settled);
                    if (outcome.status === "failed") {
                        refused.set(outcome, watchErasure());
                    }
                });
            };
            // An erase heard of since may cover them, so those stay until it turns out to have left this ledger alone.
            // One refused after it can go: following the erase waits for that one.
            for (const [outcome, erasedSince] of refused) {
                if (!erasedSince()) {
                    refused.delete(outcome);
                    replay(outcome.retry());
                }
            }
            for (const key of userId === undefined ? [] : unsentKeys(profileId)) {
                if (!sendingKeys.has(key)) {
                    const unsent = readUnsent(key);
                    if (matchesReplay(unsent, profileId)) {
                        replay(start(unsent.rows, undefined, key, ledgerSync(db).synced()).settled);
                    } else {
                        dropUnsent(key);
                    }
                }
            }
            // Those of an earlier call too: whoever asks again waits for them, not only for what is new.
            return Promise.all([...refused.keys(), ...replaying]);
        },
        subscribe: (listener) => {
            listeners.add(listener);
            // Another tab can add or clear stored commits, legacy keys included.
            // Snapshots are compared, so unrelated keys cost one re-read.
            const onStorage = () => listener();
            if (typeof window !== "undefined") {
                window.addEventListener("storage", onStorage);
            }
            return () => {
                listeners.delete(listener);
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
