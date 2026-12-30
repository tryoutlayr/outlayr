import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

import type { AdoptionQuestion } from "@/domain/ledger-adoption";

export interface AdoptionRetry {
    run: <E, R>(reconcile: Effect.Effect<void, E, R>) => Effect.Effect<boolean, E, R>;
    schedule: () => void;
}

export function createAdoptionRetry(): AdoptionRetry {
    let pending = false;

    return {
        run: (reconcile) =>
            Effect.suspend(() => {
                if (!pending) {
                    return Effect.succeed(false);
                }
                pending = false;
                return Effect.as(reconcile, true);
            }),
        schedule() {
            pending = true;
        },
    };
}

export type AdoptionOutcome = AdoptionQuestion | "defer" | "settled";
export type ReconciledStatus = AdoptionQuestion | "settled";

export interface AdoptionSlot {
    readonly accountId: string;
    inFlight: Deferred.Deferred<ReconciledStatus> | null;
    readonly retry: AdoptionRetry;
}

export const createAdoptionSlot = (accountId: string): AdoptionSlot => ({
    accountId,
    inFlight: null,
    retry: createAdoptionRetry(),
});

/** Waits out a check already running, or one that fails right after the account connected would miss its retry. */
export const retryReconcile = Effect.fn("AdoptionRetry.retryReconcile")(function* retryReconcile<E, R>(
    slot: AdoptionSlot,
    reconcile: Effect.Effect<void, E, R>
) {
    if (slot.inFlight !== null) {
        yield* Deferred.await(slot.inFlight);
    }
    return yield* slot.retry.run(reconcile);
});

export const reconcileOnce = Effect.fn("AdoptionRetry.reconcileOnce")(function* reconcileOnce<E, R>(
    slot: AdoptionSlot,
    reconcile: Effect.Effect<AdoptionOutcome, E, R>
) {
    if (slot.inFlight !== null) {
        return yield* Deferred.await(slot.inFlight);
    }
    const done = yield* Deferred.make<ReconciledStatus>();
    slot.inFlight = done;
    return yield* reconcile.pipe(
        Effect.tap((outcome) => (outcome === "defer" ? Effect.sync(slot.retry.schedule) : Effect.void)),
        Effect.map((outcome): ReconciledStatus => (outcome === "defer" ? "settled" : outcome)),
        Effect.catchCause((cause) =>
            Effect.logWarning("[outlayr] ledger adoption deferred", Cause.pretty(cause)).pipe(
                Effect.andThen(Effect.sync(slot.retry.schedule)),
                Effect.as<ReconciledStatus>("settled")
            )
        ),
        Effect.onExit((exit) =>
            Effect.sync(() => {
                slot.inFlight = null;
            }).pipe(Effect.andThen(Deferred.done(done, exit)))
        )
    );
});
