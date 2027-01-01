import type { KnownFeature } from "@outlayr/backend/confect/featureFinder";
import type { UnknownError } from "effect/Cause";
import * as Effect from "effect/Effect";

import type { AppMetaError, CorruptMetaError } from "@/data/app-meta-core";
import { belongsToAnotherAccount, noteDeletedAccount } from "@/data/ledger-adoption";
import { forgetOutcomes } from "@/data/ori-outcomes-core";
import type { OriOutcomesError } from "@/data/ori-outcomes-core";
import type { ProfilesError } from "@/data/profiles-core";
import { endSync, pauseSync } from "@/data/sync-outbox-core";
import type { SyncOutboxError } from "@/data/sync-outbox-core";
import type { Database, CloseDatabaseError } from "@/db/client";
import { closeDatabase } from "@/db/client";
import { runAccountLifecycle } from "@/lib/account-lifecycle";
import type { AccountLifecycleAction, DeletionPhase } from "@/lib/account-lifecycle";
import { forgetAnalyticsChoice } from "@/lib/analytics-choice";
import { requestUnlock } from "@/lib/app-lock";
import type { authClient } from "@/lib/auth-client";
import { forgetBudgetPush } from "@/lib/budget-push";
import { forgetCaptureLookup } from "@/lib/capture-lookup";
import type { CloudError } from "@/lib/cloud-error";
import { awaitCloudAccount, cloudAction, cloudMutation, convex } from "@/lib/convex";
import {
    DeletionResumeError,
    deletionResumeSecretKey,
    leaveDeletedAccount,
    prepareDeletion,
    recoverDeletionSecret,
    resumePersistedCloudDeletion,
    resumeProviderRevocation,
} from "@/lib/deletion-resume";
import type { StoredDeletionPreparation } from "@/lib/deletion-resume";
import { createDeviceResetGate, writeDeviceResetMarker } from "@/lib/device-data-reset";
import type { DeviceResetMarkerError } from "@/lib/device-data-reset";
import { requireMarkerOwner, resolveCloudMarker } from "@/lib/device-reset-recovery";
import { waitForProductNewsAfterSignIn } from "@/lib/product-news";
import type { ProviderRevocationError } from "@/lib/provider-revocation";
import { signInWithProvider } from "@/lib/provider-sign-in";
import { holdPushRegistration, releaseIfSignedOut } from "@/lib/push-gate";
import { forgetReviewPush } from "@/lib/review-push";
import { appRuntime } from "@/lib/runtime";
import type { SecureStorageError } from "@/lib/secure-storage";
import { SecureStorage } from "@/lib/secure-storage";

import { createCommand, createRuntimeCommand } from "./atom-command";
import { sendOutcomes } from "./ori-outcomes";
import { forgetAllUnsent } from "./ori-unsent";
import { reopenDrainsIfStillInLedger, settleBeforeSignOut, signOutToPersonal } from "./profiles-commands";

type AuthClient = NonNullable<typeof authClient>;

interface DeletionStatus {
    phase: DeletionPhase;
}

export const requestUnlockCommand = createCommand({ execute: requestUnlock, label: "app-lock:request-unlock" });

export const providerSignInCommand = createRuntimeCommand(appRuntime, {
    execute: (input: Parameters<typeof signInWithProvider>[0]) =>
        signInWithProvider(input).pipe(
            Effect.tap((userId) => (userId === undefined ? Effect.void : waitForProductNewsAfterSignIn(userId)))
        ),
    label: "cloud:provider-sign-in",
});

export const recoverDeletionCommand = createRuntimeCommand(appRuntime, {
    execute: (userId: string) =>
        requireMarkerOwner(userId).pipe(
            Effect.andThen(awaitCloudAccount(userId)),
            Effect.andThen(recoverDeletionSecret(userId)),
            Effect.timeout("30 seconds")
        ),
    label: "cloud:recover-deletion",
});

export const resolveCloudMarkerCommand = createRuntimeCommand(appRuntime, {
    execute: resolveCloudMarker,
    label: "cloud:resolve-reset-marker",
});

const cloudConfigured = Effect.suspend(() =>
    convex === null ? Effect.fail(new DeletionResumeError({ reason: "unavailable" })) : Effect.void
);

// An account can leave while the ledger still syncs as another one, whose queue exists only here.
const unlessAnothers = <A, E, R>(db: Database, accountId: string, stop: Effect.Effect<A, E, R>) =>
    belongsToAnotherAccount(db, accountId).pipe(
        Effect.flatMap((anothers) => (anothers ? Effect.void : Effect.asVoid(stop)))
    );

export const signOutCommand = createRuntimeCommand(appRuntime, {
    execute: (input: {
        accountId: string;
        allowLocal: () => void;
        client: AuthClient;
        db: Database;
        navigateToLedger: () => void;
    }) =>
        settleBeforeSignOut(input.db).pipe(
            Effect.flatMap((ownsDrains) =>
                runAccountLifecycle<
                    AppMetaError | CorruptMetaError | OriOutcomesError | ProfilesError | SyncOutboxError | UnknownError,
                    never
                >("signOut", {
                    allowLocal: input.allowLocal,
                    navigateToLedger: input.navigateToLedger,
                    quiesce: () => unlessAnothers(input.db, input.accountId, pauseSync(input.db)),
                    signOut: () =>
                        Effect.suspend(() => {
                            const release = holdPushRegistration();
                            return signOutToPersonal(
                                forgetCaptureLookup().pipe(
                                    Effect.andThen(forgetReviewPush()),
                                    Effect.andThen(forgetBudgetPush()),
                                    Effect.andThen(forgetAnalyticsChoice),
                                    Effect.andThen(sendOutcomes(input.db).pipe(Effect.timeoutOption("3 seconds"))),
                                    Effect.andThen(Effect.tryPromise(() => input.client.signOut())),
                                    Effect.andThen(forgetOutcomes(input.db)),
                                    Effect.tap(() => Effect.sync(forgetAllUnsent)),
                                    Effect.asVoid
                                )
                            ).pipe(
                                Effect.tap(() => Effect.sync(() => releaseIfSignedOut(release))),
                                Effect.onError(() => Effect.sync(release))
                            );
                        }),
                }).pipe(
                    // A step that fails before the active file moves must leave the drains open for a retry.
                    Effect.onError(() => (ownsDrains ? reopenDrainsIfStillInLedger : Effect.void))
                )
            )
        ),
    label: "cloud:sign-out",
});

export const deleteAccountCommand = createRuntimeCommand(appRuntime, {
    execute: Effect.fn("Cloud.deleteAccount")(function* deleteAccount(input: {
        action: Exclude<AccountLifecycleAction, "signOut">;
        allowLocal: () => void;
        db: Database;
        navigateToLedger: () => void;
        navigateToOnboarding: () => void;
        userId: string;
    }) {
        const { db, userId } = input;
        const storage = yield* SecureStorage;
        const deleteAll = input.action === "deleteAll";
        const resetGate = deleteAll
            ? createDeviceResetGate<
                  | AppMetaError
                  | CloseDatabaseError
                  | CloudError
                  | CorruptMetaError
                  | DeletionResumeError
                  | DeviceResetMarkerError
                  | ProviderRevocationError
                  | SecureStorageError
              >({
                  closeDatabase: closeDatabase(db),
                  completeCloudDeletion: resumePersistedCloudDeletion({ clearOnComplete: false, required: true }).pipe(
                      Effect.asVoid
                  ),
              })
            : null;
        yield* runAccountLifecycle<
            | AppMetaError
            | CloseDatabaseError
            | CloudError
            | CorruptMetaError
            | DeletionResumeError
            | DeviceResetMarkerError
            | ProviderRevocationError
            | SecureStorageError
            | SyncOutboxError
            | UnknownError,
            SecureStorage
        >(input.action, {
            advanceDeletion: (resumeSecret) =>
                cloudConfigured.pipe(
                    Effect.andThen(
                        cloudMutation<{ resumeSecret: string }, DeletionStatus>("accountDeletion:advance", {
                            resumeSecret,
                        })
                    )
                ),
            allowLocal: input.allowLocal,
            beginDeviceReset: deleteAll ? () => writeDeviceResetMarker({ phase: "cloud", userId, v: 1 }) : undefined,
            // The note goes first: once the secret is gone, no later launch would write it.
            clearDeletionSecret: () =>
                (deleteAll ? Effect.void : noteDeletedAccount(userId)).pipe(
                    Effect.andThen(storage.remove(deletionResumeSecretKey))
                ),
            eraseBilling: (resumeSecret) =>
                cloudConfigured.pipe(
                    Effect.andThen(
                        cloudAction<{ resumeSecret: string }, DeletionStatus>("accountDeletion:eraseBilling", {
                            resumeSecret,
                        })
                    )
                ),
            markDeviceCleanupReady: deleteAll ? () => writeDeviceResetMarker({ phase: "device", v: 1 }) : undefined,
            navigateToLedger: input.navigateToLedger,
            navigateToOnboarding: input.navigateToOnboarding,
            persistDeletionSecret: (preparation) => storage.set(deletionResumeSecretKey, JSON.stringify(preparation)),
            prepareDeletion: () => cloudConfigured.pipe(Effect.andThen(prepareDeletion(userId))),
            quiesce: () => unlessAnothers(db, userId, endSync(db)),
            resetDevice: resetGate ? () => resetGate.recover() : undefined,
            revokeProvider: (preparation) =>
                // SAFETY: `prepareDeletion` is the only producer and adds the pair `StoredDeletionPreparation` needs.
                resumeProviderRevocation(preparation as StoredDeletionPreparation),
        });
        yield* Effect.sync(forgetAllUnsent);
        // With the whole device reset, the file they were in is gone.
        if (!deleteAll) {
            yield* leaveDeletedAccount(userId);
            yield* forgetOutcomes(db);
        }
    }),
    label: "cloud:delete-account",
});

export interface FeatureRequest {
    appVersion: string;
    locale: string;
    notify: boolean;
    osName: string;
    osVersion: string;
    reason: string;
    submissionId: string;
    wish: string;
}

export type FeatureRequestStatus = "ok" | "invalid" | "rateLimited";

export interface FeatureRequestResult {
    feature: KnownFeature | null;
    status: FeatureRequestStatus;
}

const FEATURE_REQUEST_TIMEOUT_MS = 15_000;

export const submitFeatureRequestCommand = createCommand({
    execute: (request: FeatureRequest) =>
        cloudAction<FeatureRequest, FeatureRequestResult>("featureRequests:send", request).pipe(
            Effect.timeout(FEATURE_REQUEST_TIMEOUT_MS)
        ),
    label: "cloud:feature-request",
});

export const rejectFeatureMatchCommand = createCommand({
    execute: ({ feature, submissionId }: { feature: KnownFeature; submissionId: string }) =>
        cloudAction<{ feature: KnownFeature; submissionId: string }, FeatureRequestStatus>(
            "featureRequests:rejectMatch",
            { feature, submissionId }
        ).pipe(Effect.timeout(FEATURE_REQUEST_TIMEOUT_MS)),
    label: "cloud:feature-request-reject",
});
