import { api } from "@outlayr/backend/convex/_generated/api";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { LedgerFilledError } from "@/data/adoption-engine-core";
import { Meta } from "@/data/app-meta-core";
import { buildArchive, restoreArchive } from "@/data/archive-core";
import { eraseData } from "@/data/erase";
import { clearResidue } from "@/data/erased-traces";
import type { ResidueStores } from "@/data/erased-traces";
import {
    belongsToAnotherAccount,
    completeAdoption,
    inAdoptionTurn,
    isSettledWith,
    isAnothers,
    ledgerStateFor,
    onlyUntouched,
    releaseLedger,
    runAdoption,
} from "@/data/ledger-adoption";
import { deferAccount, finishFirstRun } from "@/data/onboarding-core";
import { reconcilePhotos } from "@/data/photo-store-core";
import type { PhotoFiles } from "@/data/photo-store-core";
import { downloadEveryPhoto } from "@/data/photo-sync-core";
import { deviceHasProfiles, ownsActiveLedger } from "@/data/profile-registry";
import { enableReplica } from "@/data/profiles";
import { yieldUnedited } from "@/data/starting-categories";
import { awaitedMaker, isSyncEnabled } from "@/data/sync-outbox-core";
import { pickCardAccount } from "@/data/wallet-state-core";
import { emptyLedger, tombstoneProfiles, wipePersonal } from "@/data/whole-erase";
import type { Database } from "@/db/client";
import { adoptionActions, adoptionPlan, choiceActions, RESUME_ADOPTION } from "@/domain/ledger-adoption";
import type { AdoptionActions, AdoptionChoice, AdoptionQuestion } from "@/domain/ledger-adoption";
import { runtimeLanguage } from "@/i18n/runtime";
import { activeProfileId } from "@/lib/active-profile";
import { adoptionEngine } from "@/lib/adoption-engine";
import { photoTransport } from "@/lib/cloud-photos";
import { awaitCloudAccount, callsRunAs, cloudQuery } from "@/lib/convex";
import { requestEraseCleanup } from "@/lib/erase-cleanup";
import { isSharedLedger } from "@/lib/joined-profiles";
import { appRuntime } from "@/lib/runtime";

import { createRuntimeCommand } from "./atom-command";
import { askErasure, whoErases } from "./ori-erasures";
import { leavingGuest, settleOutcomesSoon } from "./ori-outcomes";
import { leaveForPersonal } from "./profiles-commands";

export const finishFirstRunCommand = createRuntimeCommand(appRuntime, {
    execute: (db: Database) => finishFirstRun(db),
    label: "onboarding:finish",
});

export const clearHeardFromDueCommand = createRuntimeCommand(appRuntime, {
    execute: (db: Database) => Meta.set(db, "heardFromDue", false),
    label: "onboarding:clear-heard-from-due",
});

export const deferAccountCommand = createRuntimeCommand(appRuntime, {
    execute: (db: Database) => deferAccount(db),
    label: "onboarding:defer-account",
});

export class LedgerNotOwnedError extends Schema.TaggedError<LedgerNotOwnedError>()("LedgerNotOwnedError", {}) {
    override get message(): string {
        return "Only the owner of this profile can erase or replace its ledger";
    }
}

// Checked in the command, not only on the screen: Ori, search and a detail pane all lead here.
export const requireOwnLedger = Effect.fn("Lifecycle.requireOwnLedger")(function* requireOwnLedger() {
    if (!ownsActiveLedger()) {
        return yield* new LedgerNotOwnedError();
    }
});

export const eraseDataCommand = createRuntimeCommand(appRuntime, {
    execute: Effect.fn("Lifecycle.eraseData")(function* erase(input: {
        db: Database;
        scope: Parameters<typeof eraseData>[1];
        stores: Parameters<typeof eraseData>[2];
    }) {
        yield* requireOwnLedger();
        yield* eraseData(input.db, input.scope, input.stores);
    }),
    label: "lifecycle:erase-data",
});

export class NotPersonalError extends Schema.TaggedError<NotPersonalError>()("NotPersonalError", {}) {
    override get message(): string {
        return "Everything can only be erased from Personal";
    }
}

/** Everything the person has, here and on the server. What this phone can't do now is written down and done later. */
export const eraseEverythingCommand = createRuntimeCommand(appRuntime, {
    execute: Effect.fn("Lifecycle.eraseEverything")(function* eraseEverything(input: {
        accountId: string | null;
        billingId: string | null;
        db: Database;
        stores: ResidueStores;
    }) {
        const { db } = input;
        // A profile has its own ledger open, and the request is kept in Personal's.
        if (activeProfileId() !== undefined) {
            return yield* new NotPersonalError();
        }
        const eraser = yield* whoErases(db, input);
        const along = Effect.gen(function* ask() {
            // The server tells an account which of its profiles are shared. Without one, none can be.
            if (eraser?.isAccount !== true) {
                yield* tombstoneProfiles(db, yield* Clock.currentTimeMillis, []);
            }
            if (eraser !== null) {
                yield* askErasure(eraser);
            }
        });
        yield* wipePersonal(db, runtimeLanguage(), along);
        yield* clearResidue(db, input.stores).pipe(Effect.ensuring(settleOutcomesSoon(db)));
    }),
    label: "lifecycle:erase-everything",
});

export const exportArchive = Effect.fn("Lifecycle.exportArchive")(function* exportArchive(input: {
    db: Database;
    files: PhotoFiles;
    photos: () => Record<string, string>;
}) {
    if (yield* isSyncEnabled(input.db)) {
        yield* downloadEveryPhoto(input.db, input.files, yield* photoTransport()).pipe(
            Effect.catchCause((cause) =>
                Cause.hasInterruptsOnly(cause)
                    ? Effect.failCause(cause)
                    : Effect.logWarning("[outlayr] fetching missing photos before export failed", Cause.squash(cause))
            )
        );
    }
    return yield* buildArchive(input.db, yield* DateTime.nowAsDate, input.photos());
});

export const restoreArchiveWithPhotos = Effect.fn("Lifecycle.restoreArchive")(
    function* restoreArchiveWithPhotos(input: {
        db: Database;
        document: Parameters<typeof restoreArchive>[1];
        files: PhotoFiles;
    }) {
        yield* restoreArchive(input.db, input.document);
        yield* reconcilePhotos(input.db, input.files, yield* Clock.currentTimeMillis, deviceHasProfiles());
    }
);

// A joined profile is a copy of its owner's ledger, so signing in never offers it or pushes it whole. The account it
// already syncs as carries on, and any other lands on Personal. Null for a profile that is the account's own.
const reconcileJoinedLedger = Effect.fn("Adoption.reconcileJoinedLedger")(function* reconcileJoinedLedger(
    profileId: string,
    db: Database,
    accountId: string
) {
    // The cache can predate this sign-in, so it proves the profile is shared but not that this account is in it.
    const shared = isSharedLedger(profileId);
    const anothers = yield* belongsToAnotherAccount(db, accountId);
    if (!(shared && anothers)) {
        const memberships = yield* cloudQuery(api.profileSharing.joinedV2, {});
        if (memberships === null) {
            return "defer";
        }
        const member = memberships.some((entry) => entry.profileId === profileId);
        if (!(shared || member)) {
            return null;
        }
        if (member && !anothers) {
            yield* enableReplica(db, accountId);
            return "settled";
        }
    }
    yield* leaveForPersonal(db);
    return "defer";
});

/**
 * What was here goes, and this account starts with the currency and the starting categories. Killed in between, it is
 * an untouched ledger of nobody, which the next check gives to whoever is signed in.
 */
const startEmpty = Effect.fn("Adoption.startEmpty")(function* startEmpty<E = never>(
    db: Database,
    accountId: string,
    allowed: Effect.Effect<void, E> = Effect.void
) {
    yield* emptyLedger(db, runtimeLanguage(), Effect.andThen(allowed, releaseLedger(db)));
    yield* yieldUnedited(db);
    yield* completeAdoption(db, null, RESUME_ADOPTION, accountId);
    yield* Effect.sync(requestEraseCleanup);
});

// Holds the ledger's adoption turn, so what it reads stays true until it is done.
const settleLedgerWith = Effect.fn("Adoption.settleLedgerWith")(function* settleLedgerWith(
    db: Database,
    accountId: string
) {
    // The adoption this one waited for may have settled it.
    if (yield* isSettledWith(db, accountId)) {
        return "settled";
    }
    const profileId = activeProfileId();
    const maker = yield* awaitedMaker(db);
    const engine = adoptionEngine(db, accountId);
    // It opened before this check, so a replace could wipe an entry being written, and both sides are one profile's.
    // Ahead of the reset below, which would take the maker's name off one whose first adoption was cut short.
    if (maker !== null) {
        if (maker !== accountId || !callsRunAs(accountId)) {
            return "defer";
        }
        yield* yieldUnedited(db);
        yield* completeAdoption(db, engine, RESUME_ADOPTION, accountId);
        return "settled";
    }
    const remote = engine ? yield* engine.accountLedger() : "unknown";
    const anothers = yield* isAnothers(db, accountId);
    const plan = adoptionPlan(yield* ledgerStateFor(db, accountId), remote, anothers);
    if (plan === "anothers" || plan === "both" || plan === "both-anothers" || plan === "defer") {
        return plan;
    }
    // Everything here is on the account before, and its settings are not this one's. A save can land after the check,
    // so the wipe looks again.
    if (plan === "fresh" && anothers) {
        const untouched = ledgerStateFor(db, accountId).pipe(
            Effect.flatMap((local) => (local === "empty" ? Effect.void : Effect.fail(new LedgerFilledError())))
        );
        return yield* startEmpty(db, accountId, untouched).pipe(
            Effect.as("settled" as const),
            Effect.catchTags({ LedgerFilledError: () => Effect.succeed("anothers" as const) })
        );
    }
    // An untouched ledger still holds the starting categories and the currency picked before signing in, and only a
    // push carries them. A profile made on another phone waits for that phone's currency.
    const startsAccount = plan === "fresh" && (profileId === undefined || (yield* Meta.get(db, "profileMadeHere")));
    const actions = adoptionActions(startsAccount ? "adopt" : plan);
    if (actions) {
        if (actions.pushLocal) {
            yield* yieldUnedited(db);
        }
        const adopted = yield* completeAdoption(db, engine && onlyUntouched(db, engine), actions, accountId).pipe(
            Effect.as(true),
            Effect.catchTags({ LedgerFilledError: () => Effect.succeed(false) })
        );
        if (!adopted) {
            return anothers ? "both-anothers" : "both";
        }
        yield* settleOutcomesSoon(db);
    }
    return "settled";
});

export const reconcileAdoption = Effect.fn("Adoption.reconcile")(function* reconcile(input: {
    accountId: string;
    db: Database;
}) {
    const { accountId, db } = input;
    const profileId = activeProfileId();
    const maker = yield* awaitedMaker(db);
    if (maker !== null && maker !== accountId) {
        // Never confirmed, so what it holds exists only here. It waits for its maker, as a joined ledger does.
        yield* leaveForPersonal(db);
        return "defer";
    }
    if (maker !== null) {
        yield* awaitCloudAccount(accountId);
    }
    const joined = profileId === undefined ? null : yield* reconcileJoinedLedger(profileId, db, accountId);
    if (joined !== null) {
        return joined;
    }
    return yield* settleLedgerWith(db, accountId).pipe(inAdoptionTurn(db));
});

export class ChoiceNotReadyError extends Schema.TaggedError<ChoiceNotReadyError>()("ChoiceNotReadyError", {}) {
    override get message(): string {
        return "The account can't be read, so nothing was chosen";
    }
}

const chooseLedger = Effect.fn("Adoption.choose")(function* chooseLedger(input: {
    accountId: string;
    choice: AdoptionChoice;
    db: Database;
    question: AdoptionQuestion;
}) {
    const { accountId, choice, db, question } = input;
    // The question can stay on screen after what it asked about has changed.
    const outcome = yield* settleLedgerWith(db, accountId);
    if (outcome === "defer") {
        return yield* new ChoiceNotReadyError();
    }
    // Settled meanwhile, or another question now, which this was not an answer to.
    if (outcome !== question) {
        return outcome;
    }
    const actions = choiceActions(choice);
    const adopt =
        choice === "start-empty"
            ? startEmpty(db, accountId)
            : completeAdoption(db, adoptionEngine(db, accountId), actions, accountId);
    yield* choice === "start-empty" || actions.wipeLocal ? leavingGuest(db, accountId, adopt) : adopt;
    yield* settleOutcomesSoon(db);
    return "settled";
});

export const completeAdoptionCommand = createRuntimeCommand(appRuntime, {
    execute: (input: Parameters<typeof chooseLedger>[0]) => chooseLedger(input).pipe(inAdoptionTurn(input.db)),
    label: "adoption:complete",
});

export const runAdoptionCommand = createRuntimeCommand(appRuntime, {
    execute: (input: { accountId: string; actions: AdoptionActions; db: Database }) =>
        runAdoption(input.db, adoptionEngine(input.db, input.accountId), input.actions, input.accountId),
    label: "adoption:run",
});

export const pickCardAccountCommand = createRuntimeCommand(appRuntime, {
    execute: (input: { accountId: string | null; db: Database; text: string }) =>
        pickCardAccount(input.db, input.text, input.accountId),
    label: "pending-writes:pick-card-account",
});
