import { count, isNotNull, sql } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { outbox } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { newId } from "@/domain/ids";
import { syncPassForgotten } from "@/lib/sync-pass";

import { Meta } from "./app-meta-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";

const SyncOutboxStep = Schema.Literals(["gate", "subject", "device", "cursor", "count", "enqueue", "stamp", "reset"]);

export class SyncOutboxError extends Schema.TaggedError<SyncOutboxError>()("SyncOutboxError", {
    cause: Schema.Defect(),
    message: Schema.String,
    step: SyncOutboxStep,
}) {}

const failedAt = (step: typeof SyncOutboxStep.Type) => (cause: unknown) =>
    new SyncOutboxError({ cause, message: `Sync outbox ${step} failed`, step });

const query = <A>(step: typeof SyncOutboxStep.Type, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: failedAt(step), try: run });

export const isSyncEnabled = Effect.fn("SyncOutbox.isSyncEnabled")(function* isSyncEnabled(db: Database) {
    return yield* Meta.get(db, "syncEnabled").pipe(Effect.mapError(failedAt("gate")));
});

const isSyncPaused = (db: Database) => Meta.get(db, "syncPausedBySignOut").pipe(Effect.mapError(failedAt("gate")));

/** Off, and not because its account signed out. */
export const isSyncOffByHand = Effect.fn("SyncOutbox.isSyncOffByHand")(function* isSyncOffByHand(db: Database) {
    return !(yield* isSyncEnabled(db)) && !(yield* isSyncPaused(db));
});

/** The queue outlives the switch: it is the only record of what this account has not sent. */
export const setSyncEnabled = Effect.fn("SyncOutbox.setSyncEnabled")(function* setSyncEnabled(
    db: Database,
    enabled: boolean
) {
    yield* transaction(
        db,
        Effect.gen(function* write() {
            yield* Meta.set(db, "syncEnabled", enabled).pipe(Effect.mapError(failedAt("gate")));
            // A switch moved by hand ends any session-ended notice: the next pass starts from a clean gate.
            yield* Meta.set(db, "syncSignedOut", false).pipe(Effect.mapError(failedAt("gate")));
            yield* Meta.remove(db, ["syncPausedBySignOut"]).pipe(Effect.mapError(failedAt("gate")));
        }),
        failedAt("gate")
    );
    // Not in the engine, which is unmounted while the cloud is out of reach and would miss it.
    if (enabled) {
        yield* Effect.sync(syncPassForgotten);
    }
});

/** Sync off until the same account is back. A ledger whose switch was off already stays as the person left it. */
export const pauseSync = Effect.fn("SyncOutbox.pauseSync")(function* pauseSync(db: Database) {
    yield* transaction(
        db,
        Effect.gen(function* write() {
            const paused = (yield* isSyncEnabled(db)) || (yield* isSyncPaused(db));
            yield* setSyncEnabled(db, false);
            if (paused) {
                yield* Meta.set(db, "syncPausedBySignOut", true).pipe(Effect.mapError(failedAt("gate")));
            }
        }),
        failedAt("gate")
    );
});

/**
 * Runs once an account has the ledger open. Someone else's ends the pause: what they write here must not go up as the
 * first account's by itself.
 */
export const resumeSync = Effect.fn("SyncOutbox.resumeSync")(function* resumeSync(db: Database, accountId: string) {
    yield* transaction(
        db,
        Effect.gen(function* write() {
            if (yield* isSyncPaused(db)) {
                const adopted = yield* Meta.get(db, "ledgerAdoption").pipe(Effect.mapError(failedAt("gate")));
                const subject = yield* getSyncAccountSubject(db);
                yield* setSyncEnabled(db, adopted === accountId && subject === accountId);
            }
        }),
        failedAt("gate")
    );
});

/** For an account being deleted. A queue nobody can come back for would keep a joined ledger on this phone forever. */
export const endSync = Effect.fn("SyncOutbox.endSync")(function* endSync(db: Database) {
    yield* transaction(
        db,
        Effect.gen(function* write() {
            yield* setSyncEnabled(db, false);
            // The triggers queue for a named account, even with sync off.
            yield* Meta.remove(db, ["syncAccountSubject"]).pipe(Effect.mapError(failedAt("subject")));
            yield* query("gate", () => db.delete(outbox));
        }),
        failedAt("gate")
    );
});

export const getSyncAccountSubject = Effect.fn("SyncOutbox.getSyncAccountSubject")(function* getSyncAccountSubject(
    db: Database
) {
    return yield* Meta.get(db, "syncAccountSubject").pipe(Effect.mapError(failedAt("subject")));
});

/** Whom this phone made a profile for, until that account is confirmed. Null for any other ledger. */
export const awaitedMaker = Effect.fn("SyncOutbox.awaitedMaker")(function* awaitedMaker(db: Database) {
    if (!(yield* Meta.get(db, "profileMadeHere")) || (yield* Meta.get(db, "ledgerAdoption")) !== null) {
        return null;
    }
    return yield* getSyncAccountSubject(db);
});

export const enableSyncForAccount = Effect.fn("SyncOutbox.enableSyncForAccount")(function* enableSyncForAccount(
    db: Database,
    accountId: string
) {
    yield* transaction(
        db,
        Effect.gen(function* write() {
            yield* Meta.set(db, "syncAccountSubject", accountId).pipe(Effect.mapError(failedAt("subject")));
            yield* Meta.set(db, "syncEnabled", true).pipe(Effect.mapError(failedAt("subject")));
            yield* Meta.remove(db, ["syncPausedBySignOut"]).pipe(Effect.mapError(failedAt("subject")));
        }),
        failedAt("subject")
    );
    yield* Effect.sync(syncPassForgotten);
});

export const hasResidualSyncState = Effect.fn("SyncOutbox.hasResidualSyncState")(function* hasResidualSyncState(
    db: Database
) {
    if (yield* isSyncEnabled(db)) {
        return true;
    }
    if ((yield* outboxPendingCount(db)) > 0) {
        return true;
    }
    return (
        (yield* Meta.has(db, "syncCursor").pipe(Effect.mapError(failedAt("cursor")))) ||
        (yield* Meta.has(db, "syncedAt").pipe(Effect.mapError(failedAt("stamp"))))
    );
});

export const getOrCreateDeviceId = Effect.fn("SyncOutbox.getOrCreateDeviceId")(function* getOrCreateDeviceId(
    db: Database
) {
    const existing = yield* Meta.get(db, "syncDeviceId").pipe(Effect.mapError(failedAt("device")));
    if (existing) {
        return existing;
    }
    const minted = newId();
    yield* Meta.set(db, "syncDeviceId", minted).pipe(Effect.mapError(failedAt("device")));
    return minted;
});

export const getSyncCursor = Effect.fn("SyncOutbox.getSyncCursor")(function* getSyncCursor(db: Database) {
    return yield* Meta.get(db, "syncCursor").pipe(Effect.mapError(failedAt("cursor")));
});

export const setSyncCursor = Effect.fn("SyncOutbox.setSyncCursor")(function* setSyncCursor(
    db: Database,
    cursor: number
) {
    yield* Meta.set(db, "syncCursor", cursor).pipe(Effect.mapError(failedAt("cursor")));
});

export const outboxPendingCount = Effect.fn("SyncOutbox.outboxPendingCount")(function* outboxPendingCount(
    db: Database
) {
    const rows = yield* query("count", () => db.select({ pending: count() }).from(outbox));
    return rows[0]?.pending ?? 0;
});

/**
 * Triggers only fire once the gate opens, so this queues the ledger built before sign-in, tombstones included.
 * Run it after a "replace" adoption, or it pushes the seed categories the replace discards (convex-sync.md §5).
 */
export const enqueueAllForSync = Effect.fn("SyncOutbox.enqueueAllForSync")(function* enqueueAllForSync(db: Database) {
    const enqueuedAt = yield* Clock.currentTimeMillis;
    const columns = sql.join(
        [outbox.tableName, outbox.localId, outbox.enqueuedAt].map((column) => sql.identifier(column.name)),
        sql`, `
    );
    yield* transaction(
        db,
        Effect.try({
            catch: failedAt("enqueue"),
            try: () => {
                for (const table of SYNCED_TABLES) {
                    const { id, scope, table: synced } = SYNCED_SPECS[table];
                    // REPLACE gives pending rows a fresh seq so an in-flight drain cannot clear them.
                    db.run(sql`INSERT OR REPLACE INTO ${outbox} (${columns})
                        SELECT ${table}, ${id}, ${enqueuedAt} FROM ${synced} ${scope && sql`WHERE ${scope}`}`);
                }
            },
        }),
        failedAt("enqueue")
    );
});

export const setSyncedAt = Effect.fn("SyncOutbox.setSyncedAt")(function* setSyncedAt(db: Database, at: Date) {
    yield* Meta.set(db, "syncedAt", at.getTime()).pipe(Effect.mapError(failedAt("stamp")));
    // Only a clean pass stamps, so it is also what retires the session-ended notice.
    yield* Meta.set(db, "syncSignedOut", false).pipe(Effect.mapError(failedAt("stamp")));
});

export const resetSyncForAccountSwitch = Effect.fn("SyncOutbox.resetSyncForAccountSwitch")(
    function* resetSyncForAccountSwitch(db: Database) {
        yield* transaction(
            db,
            Effect.gen(function* write() {
                for (const table of SYNCED_TABLES) {
                    const { photos } = SYNCED_SPECS[table];
                    if (photos) {
                        yield* query("reset", () =>
                            db.update(photos.table).set({ imageKey: null }).where(isNotNull(photos.imageUri))
                        );
                    }
                }
                yield* query("reset", () => db.delete(outbox));
                yield* Meta.remove(db, [
                    "freeSyncSheetSeen",
                    "startingCategoriesSettled",
                    "syncAccountSubject",
                    "syncCursor",
                    "syncedAt",
                    "syncEnabled",
                    "syncHeldByLimit",
                    "syncPausedBySignOut",
                    "syncReread",
                    "syncRestoresReread",
                    "syncSignedOut",
                ]);
            }),
            failedAt("reset")
        );
    }
);
