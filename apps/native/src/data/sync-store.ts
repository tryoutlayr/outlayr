import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { getCalendars } from "expo-localization";

import type { Database } from "@/db/client";
import type { SyncLimit } from "@/domain/sync-limit";
import { activeProfileId } from "@/lib/active-profile";
import { syncTransport } from "@/lib/cloud-sync";
import { inboundWritesTransport } from "@/lib/cloud-webhooks";
import { currentCloudAccount } from "@/lib/convex";
import { activeLedgerIsJoined } from "@/lib/joined-profiles";

import { Meta } from "./app-meta-core";
import { pullInboundWrites } from "./inbound-writes";
import { acquireDrains, closeDrains, reopenDrains } from "./pending-writes";
import { deletedProfilesOwed, retireProfiles } from "./profile-registry";
import { seedHomeTimeZone } from "./settings-core";
import { runSync } from "./sync-engine-core";
import type { SyncCoreError } from "./sync-engine-core";
import {
    getSyncAccountSubject,
    getSyncCursor,
    isSyncEnabled,
    outboxPendingCount,
    setSyncedAt,
} from "./sync-outbox-core";
import type { SyncOutboxError } from "./sync-outbox-core";
import { invalidateAll } from "./table-invalidation";

const SyncStage = Schema.Literals(["pass", "count", "cursor", "gate", "stamp", "signedOut"]);

export class SyncError extends Schema.TaggedError<SyncError>()("SyncError", {
    cause: Schema.Defect(),
    message: Schema.String,
    stage: SyncStage,
}) {}

export const SyncTransport = Context.Reference<ReturnType<typeof syncTransport>>(
    "outlayr/data/SyncStore/SyncTransport",
    { defaultValue: syncTransport }
);

export const InboxTransport = Context.Reference<ReturnType<typeof inboundWritesTransport>>(
    "outlayr/data/SyncStore/InboxTransport",
    { defaultValue: inboundWritesTransport }
);

export class SyncStore extends Context.Service<
    SyncStore,
    {
        readonly cursor: (db: Database) => Effect.Effect<number, SyncError>;
        readonly enabled: (db: Database) => Effect.Effect<boolean, SyncError>;
        readonly pending: (db: Database) => Effect.Effect<number, SyncError>;
        readonly stamp: (db: Database) => Effect.Effect<void, SyncError>;
        readonly sync: (
            db: Database
        ) => Effect.Effect<{ readonly caughtUp: boolean; readonly heldByLimit: SyncLimit | null }, SyncError>;
    }
>()("outlayr/data/SyncStore") {}

const failedAt = (stage: typeof SyncStage.Type) => (cause: unknown) =>
    new SyncError({ cause, message: `Sync ${stage} failed`, stage });

const surfaced =
    (stage: typeof SyncStage.Type) =>
    <A>(effect: Effect.Effect<A, SyncCoreError | SyncOutboxError | SyncError>): Effect.Effect<A, SyncError> =>
        effect.pipe(
            Effect.mapError((error) => (error instanceof SyncError ? error : failedAt(stage)(error.cause))),
            Effect.catchDefect((defect) => Effect.fail(failedAt(stage)(defect)))
        );

export const make = Effect.gen(function* make() {
    const transport = yield* SyncTransport;

    const sync = Effect.fn("SyncStore.sync")(function* sync(db: Database) {
        const inbox = yield* InboxTransport;
        const subject = yield* getSyncAccountSubject(db).pipe(surfaced("gate"));
        const replaced = () => {
            const account = currentCloudAccount();
            return subject !== null && account !== null && account !== subject;
        };
        // Another account can sign in while a pass is out. Its answers settle nothing here, so they read as signed out
        // and the outbox stays for the account this ledger syncs as.
        const asSubject = <A, E>(call: Effect.Effect<A | null, E>) =>
            Effect.suspend(() =>
                replaced() ? Effect.succeed(null) : call.pipe(Effect.map((answer) => (replaced() ? null : answer)))
            );
        const { caughtUp, heldByLimit, tables } = yield* runSync(db, {
            pull: (args) => asSubject(transport.pull(args)),
            push: (args) => asSubject(transport.push(args)),
        }).pipe(
            // Before `surfaced` folds a dead session into a pass failure: the flag is the one failure Settings shows.
            Effect.catchTags({
                SyncSignedOut: (error) =>
                    // An appMeta write wakes the engine while rows wait, so rewriting the flag would retry every
                    // debounce.
                    Meta.get(db, "syncSignedOut").pipe(
                        Effect.flatMap((already) => (already ? Effect.void : Meta.set(db, "syncSignedOut", true))),
                        Effect.mapError(failedAt("signedOut")),
                        Effect.andThen(Effect.fail(failedAt("signedOut")(error)))
                    ),
            }),
            surfaced("pass")
        );
        // Outside the write transaction, so nothing repaints rows a rollback is about to remove.
        yield* Effect.try({ catch: failedAt("pass"), try: () => invalidateAll(tables) });
        // An earlier page can advance the cursor before the owner's choice arrives. A local seed would win LWW.
        if (caughtUp) {
            yield* seedHomeTimeZone(db, () =>
                activeLedgerIsJoined() ? null : (getCalendars()[0]?.timeZone ?? null)
            ).pipe(Effect.mapError(failedAt("pass")));
        }
        // A tombstone can arrive in this pass, after the registry opened. Retiring writes held files and routes, so it
        // takes the drain gate, and only when there is work: a transition refuses to start while the gate is held.
        if (activeProfileId() === undefined) {
            yield* deletedProfilesOwed(db).pipe(
                Effect.flatMap((owed) =>
                    owed.length > 0 && acquireDrains()
                        ? closeDrains().pipe(
                              Effect.andThen(retireProfiles(owed)),
                              Effect.ensuring(Effect.sync(reopenDrains))
                          )
                        : Effect.void
                ),
                Effect.catchCause((cause) => Effect.logWarning("[outlayr] deleted profiles not retired", cause))
            );
        }
        // Never blocks the pass: the rows stay on the server until a later pass parks them.
        yield* pullInboundWrites(db, inbox).pipe(
            Effect.catchCause((cause) => Effect.logWarning("[outlayr] inbound writes failed", cause))
        );
        return { caughtUp, heldByLimit };
    });

    const pending = Effect.fn("SyncStore.pending")(function* pending(db: Database) {
        return yield* outboxPendingCount(db).pipe(surfaced("count"));
    });

    const cursor = Effect.fn("SyncStore.cursor")(function* cursor(db: Database) {
        return yield* getSyncCursor(db).pipe(surfaced("cursor"));
    });

    const enabled = Effect.fn("SyncStore.enabled")(function* enabled(db: Database) {
        return yield* isSyncEnabled(db).pipe(surfaced("gate"));
    });

    const stamp = Effect.fn("SyncStore.stamp")(function* stamp(db: Database) {
        const now = yield* DateTime.nowAsDate;
        yield* setSyncedAt(db, now).pipe(surfaced("stamp"));
    });

    return SyncStore.of({ cursor, enabled, pending, stamp, sync });
});

export const layer = Layer.effect(SyncStore, make);
