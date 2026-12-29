import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import type { Database } from "@/db/client";
import type { SyncLimit } from "@/domain/sync-limit";
import { isBehindWatermark } from "@/domain/sync-wakeup";
import { listen, signals, WatchAppState } from "@/lib/app-events";
import type { Signal, Watch } from "@/lib/app-events";
import { watchSyncWatermark } from "@/lib/cloud-sync";
import { subscribeSyncNudge } from "@/lib/sync-nudge";
import { syncPassEnded, syncPassStarted } from "@/lib/sync-pass";

import { subscribeToTableChanges } from "./database-changes";
import { SyncStore } from "./sync-store";
import type { SyncError } from "./sync-store";
import { SYNCED_TABLES } from "./sync-tables";

const SYNC_DEBOUNCE = Duration.seconds(2);

export const WatchWatermark = Context.Reference<Watch<number>>("outlayr/data/SyncEngine/WatchWatermark", {
    defaultValue: () => watchSyncWatermark,
});

/** A caller outside the store asks for a pass now, e.g. a Pro purchase that lifts the free cap. */
export const WatchSyncNudge = Context.Reference<Signal>("outlayr/data/SyncEngine/WatchSyncNudge", {
    defaultValue: () => subscribeSyncNudge,
});

/**
 * A peer's push arrives as a live watermark; mount, foreground and local writes cover a dropped socket. Inert
 * until the device-local sync gate is on.
 */
export class SyncEngine extends Context.Service<SyncEngine, { readonly run: (db: Database) => Effect.Effect<void> }>()(
    "outlayr/data/SyncEngine"
) {}

const tableChanges = (tables: readonly string[]) =>
    listen<string>((listener) => {
        const unsubscribes = tables.map((table) => subscribeToTableChanges(table, () => listener(table)));
        return () => {
            for (const unsubscribe of unsubscribes) {
                unsubscribe();
            }
        };
    });

const warn = (error: SyncError) => Effect.logWarning(error.message, error.cause);

const lastPass = (exit: Exit.Exit<{ readonly caughtUp: boolean; readonly heldByLimit: SyncLimit | null }, unknown>) => {
    if (Exit.isFailure(exit)) {
        return { held: null, outcome: "failed" } as const;
    }
    const { caughtUp, heldByLimit } = exit.value;
    if (heldByLimit !== null) {
        return { held: heldByLimit, outcome: "held" } as const;
    }
    return { held: null, outcome: caughtUp ? "synced" : "partial" } as const;
};

export const make = Effect.gen(function* make() {
    const store = yield* SyncStore;
    const watchWatermark = yield* WatchWatermark;
    const watchAppState = yield* WatchAppState;
    const watchSyncNudge = yield* WatchSyncNudge;
    const inFlight = yield* Semaphore.make(1);

    const run = Effect.fn("SyncEngine.run")(function* run(db: Database) {
        const sync = store.sync(db).pipe(
            // A batch the free plan refused keeps its rows queued; stamping would rewrite appMeta and wake this engine
            // every debounce, which is faster than any retry the server could accept.
            // A pass with sync off pulls nothing, and the empty Log reads a stamp as the account's rows having arrived.
            Effect.tap(({ caughtUp, heldByLimit }) =>
                caughtUp && heldByLimit === null ? store.stamp(db) : Effect.void
            )
        );
        const reported = Effect.sync(syncPassStarted).pipe(
            Effect.andThen(sync),
            Effect.onExit((exit) => Effect.sync(() => syncPassEnded(lastPass(exit))))
        );
        const pass = store.enabled(db).pipe(
            // One that begins with sync off sends nothing, so it is not how turning it on went.
            Effect.flatMap((enabled) => (enabled ? reported : sync)),
            Effect.catchTags({ SyncError: warn }),
            Effect.uninterruptible,
            // Each pass drains the outbox the previous one left behind, so a second push must not start until the
            // first has been acknowledged.
            inFlight.withPermits(1)
        );

        const unsentWrites = tableChanges(SYNCED_TABLES).pipe(
            Stream.filterEffect(() =>
                store.pending(db).pipe(
                    Effect.map((pending) => pending > 0),
                    Effect.catchTags({ SyncError: (error) => warn(error).pipe(Effect.as(true)) })
                )
            )
        );
        const foregrounds = listen(watchAppState, (state) => state === "active");
        const backgrounds = listen(watchAppState, (state) => state === "background");
        const settledWrites = Stream.merge(unsentWrites.pipe(Stream.as(true)), backgrounds.pipe(Stream.as(false))).pipe(
            Stream.debounce(SYNC_DEBOUNCE),
            Stream.filter(Boolean)
        );

        const gate = Stream.merge(Stream.succeed(undefined), tableChanges(["appMeta"])).pipe(
            Stream.filterMapEffect(() => store.enabled(db).pipe(Effect.tapError(warn), Effect.result)),
            Stream.changes
        );
        const behindWatermark = gate.pipe(
            // Open only while the gate is on: a signed-out install must not hold a live subscription to the backend.
            Stream.switchMap((enabled) => (enabled ? listen(watchWatermark) : Stream.empty)),
            // Wait for the running pull to advance the cursor. Filter before the sliding buffer so an echo
            // cannot evict a queued local write.
            Stream.filterEffect((watermark) =>
                store.cursor(db).pipe(
                    inFlight.withPermits(1),
                    Effect.map((cursor) => isBehindWatermark(watermark, cursor)),
                    Effect.catchTags({ SyncError: (error) => warn(error).pipe(Effect.as(false)) })
                )
            )
        );

        const triggers: Stream.Stream<unknown>[] = [
            Stream.succeed(undefined),
            foregrounds,
            settledWrites,
            behindWatermark,
            gate.pipe(Stream.drop(1), Stream.filter(Boolean)),
            signals(watchSyncNudge),
        ];
        yield* Stream.mergeAll(triggers, { concurrency: "unbounded" }).pipe(
            Stream.buffer({ capacity: 1, strategy: "sliding" }),
            Stream.runForEach(() => pass)
        );
    });

    return SyncEngine.of({ run });
});

export const layer = Layer.effect(SyncEngine, make);
