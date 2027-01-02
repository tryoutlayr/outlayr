import { api } from "@outlayr/backend/convex/_generated/api";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { noteDeletedAccount } from "@/data/ledger-adoption";

import { DeletionPhase, resumeCloudDeletion } from "./account-lifecycle";
import type { DeletionPreparation } from "./account-lifecycle";
import { authClient } from "./auth-client";
import { cloudAction, cloudMutation, cloudQuery, convex } from "./convex";
import { resetAnalyticsIdentity } from "./posthog";
import { providerBindingFor, revokeGoogleProviderSubject } from "./provider-revocation";
import type { ProviderBinding } from "./provider-revocation";
import { SecureStorage } from "./secure-storage";

export const deletionResumeSecretKey = "outlayr.account-deletion-resume";

export interface StoredDeletionPreparation extends DeletionPreparation {
    provider: ProviderBinding["provider"];
    providerSubject: string;
    userId?: string;
}

const MESSAGES = {
    apple: "Apple provider revocation failed",
    reauthenticate: "Cloud deletion recovery requires reauthentication",
    unavailable: "Cloud deletion is unavailable",
} as const;

export class DeletionResumeError extends Schema.TaggedError<DeletionResumeError>()("DeletionResumeError", {
    cause: Schema.optional(Schema.Defect()),
    reason: Schema.Literals(["apple", "reauthenticate", "unavailable"]),
}) {
    override get message(): string {
        return MESSAGES[this.reason];
    }
}

/**
 * Loose: `resumeProviderRevocation` writes the record back with a `googleLocalReceipt`, and rejecting that extra
 * field would strand the deletion the record exists to survive.
 */
const StoredPreparation = Schema.StructWithRest(
    Schema.Struct({
        provider: Schema.Literals(["apple", "google", "password"]),
        providerSubject: Schema.String,
        receiptChallenge: Schema.String,
        resumeSecret: Schema.String,
        // Absent in one an older build kept.
        userId: Schema.optionalKey(Schema.String),
    }),
    [Schema.Record(Schema.String, Schema.Unknown)]
);

const decodeStoredPreparation = Schema.decodeUnknownOption(Schema.fromJsonString(StoredPreparation));
const encodeStoredPreparation = Schema.encodeSync(Schema.fromJsonString(StoredPreparation));

export const prepareDeletion = Effect.fn("DeletionResume.prepare")(function* prepareDeletion(userId: string) {
    const { provider, providerSubject } = yield* providerBindingFor(userId);
    const preparation = yield* cloudMutation(api.accountDeletion.prepare, {});
    return { ...preparation, provider, providerSubject, userId };
});

const isDeletionPhase = Schema.is(DeletionPhase);

export const recoverDeletionSecret = Effect.fn("DeletionResume.recoverSecret")(function* recoverSecret(userId: string) {
    const { phase, ...preparation } = yield* prepareDeletion(userId);
    // Older servers return no phase. Persisting their fresh secret would start a deletion on the next boot.
    if (!isDeletionPhase(phase)) {
        return yield* new DeletionResumeError({ reason: "unavailable" });
    }
    if (phase !== "prepared") {
        // Rotating a started job revokes the session that just authenticated this request.
        authClient?.$store.notify("$sessionSignal");
        const storage = yield* SecureStorage;
        yield* storage.set(deletionResumeSecretKey, encodeStoredPreparation(preparation));
    }
    return phase;
});

export const resumeProviderRevocation = Effect.fn("DeletionResume.resumeProviderRevocation")(
    function* resumeProviderRevocation(preparation: StoredDeletionPreparation) {
        if (convex === null) {
            return yield* new DeletionResumeError({ reason: "reauthenticate" });
        }
        if (preparation.provider === "password") {
            yield* cloudMutation(api.accountDeletion.recordCredentialOnly, { resumeSecret: preparation.resumeSecret });
            return;
        }
        if (preparation.provider === "google") {
            const storage = yield* SecureStorage;
            yield* revokeGoogleProviderSubject(preparation.providerSubject);
            yield* storage.set(
                deletionResumeSecretKey,
                encodeStoredPreparation({ ...preparation, googleLocalReceipt: preparation.receiptChallenge })
            );
            yield* cloudMutation(api.accountDeletion.submitGoogleLocalReceipt, {
                receiptChallenge: preparation.receiptChallenge,
                resumeSecret: preparation.resumeSecret,
            });
            return;
        }
        if (authClient === null) {
            return yield* new DeletionResumeError({ reason: "reauthenticate" });
        }
        const client = authClient;
        const response = yield* Effect.tryPromise({
            catch: (cause) => new DeletionResumeError({ cause, reason: "apple" }),
            try: () =>
                client.$fetch("/apple/revoke", {
                    body: { resumeSecret: preparation.resumeSecret },
                    method: "POST",
                }),
        });
        if (response.error) {
            return yield* new DeletionResumeError({ reason: "apple" });
        }
        yield* cloudMutation(api.accountDeletion.recordAppleRevocation, { resumeSecret: preparation.resumeSecret });
    }
);

/**
 * The server ended the session, so this drops the phone's copy and, already aborted, sends nothing: a late answer
 * would clear whoever signs in next. A deletion can also finish after someone else signed in here, and they stay.
 */
export const leaveDeletedAccount = (userId: string) =>
    Effect.sync(() => {
        if (authClient?.$store.atoms.session?.get().data?.user.id !== userId) {
            return;
        }
        const request = new AbortController();
        request.abort();
        authClient.signOut({ fetchOptions: { signal: request.signal } }).catch(() => undefined);
    });

export const resumePersistedCloudDeletion = Effect.fn("DeletionResume.resumePersisted")(
    function* resumePersistedCloudDeletion({
        clearOnComplete = true,
        required = false,
    }: {
        clearOnComplete?: boolean;
        required?: boolean;
    } = {}) {
        if (convex === null) {
            if (required) {
                return yield* new DeletionResumeError({ reason: "reauthenticate" });
            }
            return false;
        }
        const storage = yield* SecureStorage;
        const raw = yield* storage.get(deletionResumeSecretKey);
        const preparation = raw === null ? null : Option.getOrNull(decodeStoredPreparation(raw));
        if (preparation === null) {
            if (required) {
                return yield* new DeletionResumeError({ reason: "reauthenticate" });
            }
            return false;
        }
        resetAnalyticsIdentity();
        const poll = Effect.fn("DeletionResume.poll")(function* poll() {
            const at = yield* Clock.currentTimeMillis;
            return yield* cloudQuery(api.accountDeletion.poll, { at, resumeSecret: preparation.resumeSecret });
        });
        const status = yield* poll();
        if (status === null) {
            return yield* new DeletionResumeError({ reason: "reauthenticate" });
        }
        if (status.phase !== "complete") {
            yield* resumeCloudDeletion(status.phase, preparation, {
                advanceDeletion: (resumeSecret) => cloudMutation(api.accountDeletion.advance, { resumeSecret }),
                eraseBilling: (resumeSecret) => cloudAction(api.accountDeletion.eraseBilling, { resumeSecret }),
                revokeProvider: () => resumeProviderRevocation(preparation),
            });
            const completed = yield* poll();
            if (completed?.phase !== "complete") {
                return yield* new DeletionResumeError({ reason: "reauthenticate" });
            }
        }
        if (clearOnComplete) {
            // It can have completed on the server while the app was closed.
            if (preparation.userId !== undefined) {
                yield* noteDeletedAccount(preparation.userId);
            }
            yield* storage.remove(deletionResumeSecretKey);
            // Last: it remounts the app, and the account page would resume a deletion still on record.
            if (preparation.userId !== undefined) {
                yield* leaveDeletedAccount(preparation.userId);
            }
        }
        return true;
    }
);
