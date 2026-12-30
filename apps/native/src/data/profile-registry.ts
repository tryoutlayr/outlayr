import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/expo-sqlite/migrator";
import * as Effect from "effect/Effect";

import { SYNCED_SPECS } from "@/data/sync-tables";
import { closeDatabase, openDatabase } from "@/db/client";
import type { Database } from "@/db/client";
import { ensureOutboxTriggers } from "@/db/outbox-triggers";
import { profiles } from "@/db/schema";
import { parseProfileId, PERSONAL_DATABASE } from "@/domain/profiles";
import { activeProfileId } from "@/lib/active-profile";
import { isJoinedProfile, joinedProfilesCache } from "@/lib/joined-profiles";
import { hasPendingQueueWork, retireLedger } from "@/lib/widget-bridge";

import migrationsBundle from "../../drizzle/migrations";
import { canGo } from "./erased-profiles";
import { emptiedAt } from "./erased-traces";
import { deleteProfileLedger, profileLedgerDeletionPending, profileLedgerIds } from "./profile-ledger-files";

let registry: { db: Database; own: boolean } | null = null;

/**
 * Tombstoned profiles whose ledger, held captures or routes are still on this device. Tombstones arrive from the
 * server, so this reruns after a Personal sync, not only when the registry opens.
 */
export const deletedProfilesOwed = Effect.fn("ProfileRegistry.deletedOwed")(function* deletedProfilesOwed(
    db: Database
) {
    const deleted = yield* Effect.tryPromise(() =>
        db.select({ id: profiles.id }).from(profiles).where(isNotNull(profiles.deletedAt))
    );
    const owed: string[] = [];
    for (const row of deleted) {
        // Registry rows arrive from the server, so an id that names no ledger is not ours to delete.
        const id = parseProfileId(row.id);
        if (id !== undefined && (profileLedgerDeletionPending(id) || hasPendingQueueWork(id))) {
            owed.push(id);
        }
    }
    return owed;
});

export const retireProfiles = Effect.fn("ProfileRegistry.retire")(function* retireProfiles(ids: readonly string[]) {
    const active = activeProfileId();
    for (const id of ids) {
        // Never delete the ledger this runtime has open: a later launch retires it once it is not active.
        if (id === active || !(yield* canGo(profileRegistry(), id))) {
            continue;
        }
        yield* Effect.sync(() => retireLedger(id));
        yield* deleteProfileLedger(id);
    }
});

export const openProfileRegistry = Effect.fn("ProfileRegistry.open")(function* openProfileRegistry(active: Database) {
    if (activeProfileId() === undefined) {
        registry = { db: active, own: false };
        yield* retireProfiles(yield* deletedProfilesOwed(active));
        return;
    }
    if (registry?.own) {
        return;
    }
    // Until `registry` owns this connection nothing else can close it, so no failure or interrupt may land in between.
    yield* Effect.uninterruptible(
        Effect.gen(function* own() {
            const personal = yield* Effect.try(() => openDatabase(PERSONAL_DATABASE));
            yield* Effect.gen(function* install() {
                yield* Effect.tryPromise(() => migrate(personal, migrationsBundle));
                // Profile edits from here must still queue for Personal's push; its triggers are built at boot.
                yield* Effect.try(() => ensureOutboxTriggers(personal, SYNCED_SPECS));
            }).pipe(Effect.onError(() => closeDatabase(personal).pipe(Effect.ignore)));
            registry = { db: personal, own: true };
        })
    );
});

export function profileRegistry(): Database {
    if (registry === null) {
        throw new Error("profileRegistry was read before LocalDatabase.open");
    }
    return registry.db;
}

/** Whether the person ever had everything erased. The ledger of a profile given back is not told, only emptied. */
export const knowsErase = Effect.fn("ProfileRegistry.knowsErase")(function* knowsErase(db: Database) {
    return (yield* emptiedAt(db)) > 0 || (registry !== null && (yield* emptiedAt(registry.db)) > 0);
});

export const closeProfileRegistry = Effect.fn("ProfileRegistry.close")(function* closeProfileRegistry() {
    const held = registry;
    registry = null;
    if (held?.own) {
        yield* closeDatabase(held.db);
    }
});

export function deviceHasProfiles(): boolean {
    const { departed, joined } = joinedProfilesCache();
    return (
        activeProfileId() !== undefined ||
        // An inactive joined ledger still owns photos this device must not purge.
        joined.length > 0 ||
        departed.length > 0 ||
        // Starting empty takes an account's profiles off the list and keeps their files, which still name photos.
        profileLedgerIds().length > 0 ||
        profileRegistry().select({ id: profiles.id }).from(profiles).where(isNull(profiles.deletedAt)).limit(1).all()
            .length > 0
    );
}

/** Only a ledger this device knows is the person's own: a profile it cannot place may be someone else's. */
export function ownsActiveLedger(): boolean {
    const active = activeProfileId();
    if (active === undefined) {
        return true;
    }
    return (
        !isJoinedProfile(active) &&
        profileRegistry()
            .select({ id: profiles.id })
            .from(profiles)
            .where(and(eq(profiles.id, active), isNull(profiles.deletedAt)))
            .limit(1)
            .all().length > 0
    );
}
