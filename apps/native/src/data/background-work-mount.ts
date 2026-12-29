import { useAtomMount } from "@effect/atom-react/Hooks";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Atom from "effect/reactivity/Atom";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import type { Database } from "@/db/client";
import { launchAndForegrounds, signals, WatchAppState } from "@/lib/app-events";
import { armChosenReminder } from "@/lib/chosen-reminder";
import { CloudError } from "@/lib/cloud-error";
import { photoTransport } from "@/lib/cloud-photos";
import { callsRunAs, subscribeCloudAuthenticated, subscribeCloudReconnect } from "@/lib/convex";
import { DailyReminderSteps } from "@/lib/daily-reminder-sync";
import { DueReminderPasses } from "@/lib/due-reminder-sync";
import { EnrichmentSync } from "@/lib/enrichment-sync";
import { subscribeEraseCleanup } from "@/lib/erase-cleanup";
import { finishErase } from "@/lib/erase-residue";
import { syncInstallmentReminders } from "@/lib/installment-reminder-sync";
import { subscribeJoinedReconcile } from "@/lib/joined-profiles";
import { replateLogos } from "@/lib/logo-replate";
import { photoFiles } from "@/lib/photo-storage";
import { syncProSetupReminders } from "@/lib/pro-setup-reminder-sync";
import { watchJoinedProfiles } from "@/lib/profile-sharing";
import { reconcileDailyReminder } from "@/lib/reminder-sync";
import { appRuntime } from "@/lib/runtime";
import { indexSpotlight } from "@/lib/spotlight";
import { syncSubscriptionReminders } from "@/lib/subscription-reminder-sync";
import { SystemSurfaces } from "@/lib/system-sync";
import { reconcileJoinedProfiles } from "@/state/joined-profiles-commands";
import { leaveErasedProfile } from "@/state/leave-erased-profile";
import { settleOutcomes } from "@/state/ori-outcomes";
import { publishWidgets } from "@/widgets/publish";

import { BackgroundProgram } from "./background-program";
import { clockWakeAtom } from "./clock-wake";
import { useLedgerZone } from "./ledger-zone";
import { reconcilePhotos } from "./photo-store-core";
import { PhotoPasses, PhotoSync } from "./photo-sync";
import { PhotoTransferError, runPhotoSync } from "./photo-sync-core";
import { deviceHasProfiles } from "./profile-registry";
import { getSyncAccountSubject } from "./sync-outbox-core";

const backgroundSurfaces = Layer.mergeAll(
    Layer.succeed(
        DailyReminderSteps,
        DailyReminderSteps.of({
            arm: armChosenReminder,
            sync: (db) =>
                reconcileDailyReminder(db).pipe(
                    Effect.ensuring(
                        syncProSetupReminders(db).pipe(
                            Effect.catchCause((cause) =>
                                Effect.logWarning("[outlayr] pro setup reminders failed", cause)
                            )
                        )
                    )
                ),
        })
    ),
    Layer.succeed(
        DueReminderPasses,
        DueReminderPasses.of({ installment: syncInstallmentReminders, subscription: syncSubscriptionReminders })
    ),
    Layer.succeed(SystemSurfaces, SystemSurfaces.of({ indexSpotlight: (db) => indexSpotlight(db), publishWidgets }))
);

const syncLedgerPhotos = Effect.fn("BackgroundWork.syncLedgerPhotos")(function* syncLedgerPhotos(db: Database) {
    const subject = yield* getSyncAccountSubject(db).pipe(
        Effect.mapError((cause) => new PhotoTransferError({ cause, operation: "rows" }))
    );
    const transport = yield* photoTransport();
    const asSubject = Effect.suspend(() =>
        callsRunAs(subject)
            ? Effect.void
            : Effect.fail(
                  new CloudError({
                      cause: new Error("The ledger syncs as another account"),
                      kind: "mutation",
                      path: "photos:requestUpload",
                  })
              )
    );
    return yield* runPhotoSync(db, photoFiles, {
        ...transport,
        // A pass outlives a sign-in, and so does a call waiting to reconnect. The photo goes to whoever is answered.
        requestUpload: (name, bytes) =>
            asSubject.pipe(
                Effect.andThen(transport.requestUpload(name, bytes)),
                Effect.tap(() => asSubject)
            ),
    });
});

const photoPasses = Layer.effect(
    PhotoPasses,
    Effect.gen(function* photoPassesMake() {
        const http = yield* HttpClient.HttpClient;
        return PhotoPasses.of({
            reconcile: (db, nowMs) => reconcilePhotos(db, photoFiles, nowMs, deviceHasProfiles()),
            replateLogos,
            sync: (db) => syncLedgerPhotos(db).pipe(Effect.provideService(HttpClient.HttpClient, http)),
        });
    })
);

export const backgroundProgramAtom = Atom.family((db: Database) =>
    appRuntime
        .atom(
            BackgroundProgram.pipe(
                Effect.flatMap((program) => program.run(db)),
                Effect.provide(backgroundSurfaces)
            )
        )
        .pipe(Atom.withLabel("background-work:program"))
);

const outcomeReportsAtom = Atom.family((db: Database) =>
    appRuntime
        .atom(
            Effect.gen(function* outcomeReports() {
                const watchAppState = yield* WatchAppState;
                const cleanUp = Effect.andThen(finishErase(db), leaveErasedProfile(db)).pipe(
                    Semaphore.makeUnsafe(1).withPermits(1)
                );
                const settling = Stream.mergeAll(
                    [
                        launchAndForegrounds(watchAppState),
                        signals(subscribeCloudAuthenticated),
                        signals(subscribeCloudReconnect),
                    ],
                    { concurrency: "unbounded" }
                ).pipe(
                    Stream.buffer({ capacity: 1, strategy: "sliding" }),
                    Stream.runForEach(() => Effect.andThen(cleanUp, settleOutcomes(db)))
                );
                // Apart: the other one can wait minutes for the server, and it asks for this one itself.
                const cleaning = signals(subscribeEraseCleanup).pipe(
                    Stream.buffer({ capacity: 1, strategy: "sliding" }),
                    Stream.runForEach(() => cleanUp)
                );
                yield* Effect.all([settling, cleaning], { concurrency: "unbounded", discard: true });
            })
        )
        .pipe(Atom.withLabel("background-work:ori-outcomes"))
);

export const enrichmentSyncAtom = Atom.family((db: Database) =>
    appRuntime
        .atom(EnrichmentSync.pipe(Effect.flatMap((enrichment) => enrichment.run(db))))
        .pipe(Atom.withLabel("background-work:enrichment"))
);

export const photoReconcileAtom = Atom.family((db: Database) =>
    appRuntime
        .atom(
            PhotoSync.pipe(
                Effect.flatMap((photos) => photos.reconcile(db)),
                Effect.provide(photoPasses)
            )
        )
        .pipe(Atom.withLabel("background-work:photo-reconcile"))
);

export const photoSyncAtom = Atom.family((db: Database) =>
    appRuntime
        .atom(
            PhotoSync.pipe(
                Effect.flatMap((photos) => photos.run(db)),
                Effect.provide(photoPasses)
            )
        )
        .pipe(Atom.withLabel("background-work:photo-sync"))
);

const reconcileJoinedAtom = appRuntime
    .atom(
        Effect.gen(function* joinedProfiles() {
            const reconcile = reconcileJoinedProfiles().pipe(
                Effect.catchCause((cause) => Effect.logWarning("[outlayr] joined profiles not reconciled", cause))
            );
            // Subscribed before the first pass, and it runs on every launch: a second device only learns of a
            // membership from the server, and a claim that died before writing the cache is still recorded.
            // The live list catches an owner's removal while the app stays open, before any sync is refused.
            yield* Stream.mergeAll(
                [Stream.succeed(undefined), signals(subscribeJoinedReconcile), signals(watchJoinedProfiles)],
                { concurrency: "unbounded" }
            ).pipe(
                Stream.buffer({ capacity: 1, strategy: "sliding" }),
                Stream.runForEach(() => reconcile)
            );
        })
    )
    .pipe(Atom.withLabel("background-work:joined-profiles"));

export function BackgroundProgramMount({ db }: { db: Database }) {
    useAtomMount(backgroundProgramAtom(db));
    useAtomMount(photoReconcileAtom(db));
    const zone = useLedgerZone(db);
    useAtomMount(clockWakeAtom(db)(zone));
    return null;
}

/** Without a session too: what the last one left behind is forgotten. */
export function OriOutcomesMount({ db }: { db: Database }) {
    useAtomMount(outcomeReportsAtom(db));
    return null;
}

export function EnrichmentSyncMount({ db }: { db: Database }) {
    useAtomMount(enrichmentSyncAtom(db));
    return null;
}

export function PhotoSyncMount({ db }: { db: Database }) {
    useAtomMount(photoSyncAtom(db));
    return null;
}

export function JoinedProfilesMount() {
    useAtomMount(reconcileJoinedAtom);
    return null;
}
