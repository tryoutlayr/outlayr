import { count, eq, gt, isNotNull, isNull, or } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import type { Database } from "@/db/client";
import { categories, oriOutcomes, profiles } from "@/db/schema";
import { transaction } from "@/db/transaction";
import type { AdoptionActions } from "@/domain/ledger-adoption";
import { RESUME_ADOPTION } from "@/domain/ledger-adoption";
import { activeProfileId } from "@/lib/active-profile";
import { activeLedgerIsJoined } from "@/lib/joined-profiles";

import { AdoptionEngineError, LedgerFilledError } from "./adoption-engine-core";
import type { accountLedgerState, discardAccountLedger, replaceLocalFromAccount } from "./adoption-engine-core";
import { Meta } from "./app-meta-core";
import { SEEDED_CATEGORY_NAMES } from "./categories-core";
import { profileRegistry } from "./profile-registry";
import {
    awaitedMaker,
    enableSyncForAccount,
    enqueueAllForSync,
    getSyncAccountSubject,
    hasResidualSyncState,
    isSyncEnabled,
    outboxPendingCount,
    resetSyncForAccountSwitch,
    setSyncEnabled,
} from "./sync-outbox-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";

export class LedgerAdoptionError extends Schema.TaggedError<LedgerAdoptionError>()("LedgerAdoptionError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "Reading or adopting the local ledger failed";
    }
}

export class AdoptionEngineMissingError extends Schema.TaggedError<AdoptionEngineMissingError>()(
    "AdoptionEngineMissingError",
    { wipeAccount: Schema.Boolean, wipeLocal: Schema.Boolean }
) {
    override get message(): string {
        return `Destructive adoption actions (local: ${this.wipeLocal}, account: ${this.wipeAccount}) need a sync engine.`;
    }
}

const query = <A>(run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new LedgerAdoptionError({ cause }), try: run });

const SEEDED_CATEGORY_COUNT = SEEDED_CATEGORY_NAMES.expense.length + SEEDED_CATEGORY_NAMES.income.length;

// A build without an engine reports `unknown` and every plan defers, leaving both ledgers untouched.
export interface AdoptionEngine {
    accountLedger: () => ReturnType<typeof accountLedgerState>;
    discardAccountLedger: () => ReturnType<typeof discardAccountLedger>;
    replaceFromAccount: (
        accountId?: string,
        replaceable?: Parameters<typeof replaceLocalFromAccount>[3]
    ) => ReturnType<typeof replaceLocalFromAccount>;
}

const turns = new WeakMap<Database, Semaphore.Semaphore>();

/**
 * One check or choice per ledger at a time. A replace writes in one transaction, but the app reads on that same
 * connection, so another check would count the account's rows as this phone's before their marker is there.
 */
export const inAdoptionTurn =
    (db: Database) =>
    <A, E, R>(adoption: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
        const turn = turns.get(db) ?? Semaphore.makeUnsafe(1);
        turns.set(db, turn);
        return turn.withPermits(1)(adoption);
    };

// The starting categories and the settings are there before anyone writes anything.
const CONTENT_TABLES = SYNCED_TABLES.filter((table) => table !== "appMeta" && table !== "categories");

// Tombstones count as content: a row deleted offline is a decision this device made. `seedCategories` stamps every
// row with `dateCreated` equal to `updatedAt`, so an edit, deletion or different count reads as touched. Every
// uncertainty resolves toward `populated`: wrong that way asks a question, wrong the other way destroys a ledger.
export const localLedgerState = Effect.fn("LedgerAdoption.localLedgerState")(function* localLedgerState(db: Database) {
    const contentCounts = yield* Effect.all(
        CONTENT_TABLES.map((table) => query(() => db.select({ total: count() }).from(SYNCED_SPECS[table].table))),
        { concurrency: "unbounded" }
    );
    if (contentCounts.some((rows) => (rows[0]?.total ?? 0) > 0)) {
        return "populated";
    }

    const [all] = yield* query(() => db.select({ total: count() }).from(categories));
    if ((all?.total ?? 0) !== SEEDED_CATEGORY_COUNT) {
        return "populated";
    }
    const [touched] = yield* query(() =>
        db
            .select({ total: count() })
            .from(categories)
            .where(
                or(
                    isNotNull(categories.deletedAt),
                    isNull(categories.dateCreated),
                    gt(categories.updatedAt, categories.dateCreated)
                )
            )
    );
    return (touched?.total ?? 0) > 0 ? "populated" : "empty";
});

export const adoptedAccount = Effect.fn("LedgerAdoption.adoptedAccount")(function* adoptedAccount(db: Database) {
    return yield* Meta.get(db, "ledgerAdoption");
});

/** Whether this ledger still syncs as someone else, whose unsent entries it may hold. */
export const belongsToAnotherAccount = Effect.fn("LedgerAdoption.belongsToAnotherAccount")(
    function* belongsToAnotherAccount(db: Database, accountId: string) {
        const names = yield* Effect.all([adoptedAccount(db), getSyncAccountSubject(db)]);
        return names.some((name) => name !== null && name !== accountId);
    }
);

/** On this phone only. Kept with Personal, so it holds for every profile here. */
export const noteDeletedAccount = Effect.fn("LedgerAdoption.noteDeletedAccount")(function* noteDeletedAccount(
    accountId: string
) {
    const registry = profileRegistry();
    const deleted = yield* Meta.get(registry, "deletedAccounts");
    yield* Meta.set(registry, "deletedAccounts", [...new Set([...deleted, accountId])]);
});

/** Whether this ledger is of another account that still exists. A deleted one left it to whoever has the phone. */
export const isAnothers = Effect.fn("LedgerAdoption.isAnothers")(function* isAnothers(db: Database, accountId: string) {
    const names = yield* Effect.all([adoptedAccount(db), getSyncAccountSubject(db)]);
    const deleted = yield* Meta.get(profileRegistry(), "deletedAccounts");
    return names.some((name) => name !== null && name !== accountId && !deleted.includes(name));
});

/** What another account has not sent counts too, such as a setting: nothing else holds it. */
export const ledgerStateFor = Effect.fn("LedgerAdoption.ledgerStateFor")(function* ledgerStateFor(
    db: Database,
    accountId: string
) {
    if ((yield* isAnothers(db, accountId)) && (yield* outboxPendingCount(db)) > 0) {
        return "populated";
    }
    return yield* localLedgerState(db);
});

/** For a replace nobody chose: the ledger was untouched when it was planned, and the download can take minutes. */
export const onlyUntouched = (db: Database, engine: AdoptionEngine): AdoptionEngine => ({
    ...engine,
    replaceFromAccount: (accountId, before = Effect.void) =>
        engine.replaceFromAccount(
            accountId,
            (accountId === undefined ? localLedgerState(db) : ledgerStateFor(db, accountId)).pipe(
                Effect.mapError((cause) => new AdoptionEngineError({ cause, operation: "read" })),
                Effect.flatMap((local) => (local === "empty" ? before : Effect.fail(new LedgerFilledError())))
            )
        ),
});

/** Whether this ledger already syncs as the account, so there is nothing left to decide. */
export const isSettledWith = Effect.fn("LedgerAdoption.isSettledWith")(function* isSettledWith(
    db: Database,
    accountId: string
) {
    return (yield* adoptedAccount(db)) === accountId && (yield* getSyncAccountSubject(db)) === accountId;
});

export const markAdopted = Effect.fn("LedgerAdoption.markAdopted")(function* markAdopted(
    db: Database,
    accountId: string
) {
    yield* Meta.set(db, "ledgerAdoption", accountId);
});

/** Takes the ledger off the account before. Only along with an answer: the queue is all that has its unsent changes. */
export const prepareAccountAdoption = Effect.fn("LedgerAdoption.prepareAccountAdoption")(
    function* prepareAccountAdoption(db: Database, accountId: string) {
        const [marker, syncSubject, residual] = yield* Effect.all(
            [adoptedAccount(db), getSyncAccountSubject(db), hasResidualSyncState(db)],
            { concurrency: "unbounded" }
        );
        // An older build's yes names nobody. Once this account adopts, it would read as this account's.
        if (marker !== accountId && (yield* Meta.get(db, "freeSyncOptIn")) === "true") {
            yield* Meta.remove(db, ["freeSyncOptIn"]);
        }
        const sameSubject = syncSubject === accountId;
        if ((marker === accountId && sameSubject) || (marker === null && sameSubject && !residual)) {
            return;
        }
        if (marker !== null || syncSubject !== null || residual) {
            yield* resetSyncForAccountSwitch(db);
        }
    }
);

/** For a ledger about to be emptied. The profiles go off the list and keep their files, for the account they are of. */
export const releaseLedger = Effect.fn("LedgerAdoption.release")(function* releaseLedger(db: Database) {
    yield* resetSyncForAccountSwitch(db);
    yield* Meta.remove(db, ["freeSyncOptIn", "ledgerAdoption"]);
    yield* query(() => db.delete(profiles));
    yield* query(() => db.delete(oriOutcomes));
});

const runWipes = Effect.fn("LedgerAdoption.runWipes")(function* runWipes(
    engine: AdoptionEngine | null,
    actions: AdoptionActions,
    accountId: string | undefined,
    before?: Parameters<AdoptionEngine["replaceFromAccount"]>[1]
) {
    if (!(actions.wipeLocal || actions.wipeAccount)) {
        return;
    }
    if (!engine) {
        return yield* new AdoptionEngineMissingError({
            wipeAccount: actions.wipeAccount,
            wipeLocal: actions.wipeLocal,
        });
    }
    if (actions.wipeAccount) {
        yield* engine.discardAccountLedger();
    }
    if (actions.wipeLocal) {
        yield* engine.replaceFromAccount(accountId, before);
    }
});

// One transaction: a ledger left syncing without its marker sends its rows up, and the next launch asks about them.
const startSync = <E = never, E2 = never>(
    db: Database,
    actions: AdoptionActions,
    accountId: string | undefined,
    {
        before = Effect.void,
        mark = Effect.void,
    }: { before?: Effect.Effect<void, E>; mark?: Effect.Effect<void, E2> } = {}
) =>
    transaction(
        db,
        Effect.gen(function* start() {
            yield* before;
            if (accountId === undefined) {
                yield* setSyncEnabled(db, true);
            } else if (!(yield* isSyncEnabled(db))) {
                yield* enableSyncForAccount(db, accountId);
            }
            // A joined ledger is a copy of its owner's, and its queue already holds what this person has not sent.
            if (actions.pushLocal && !activeLedgerIsJoined()) {
                yield* enqueueAllForSync(db);
            }
            yield* mark;
        }),
        (cause) => new LedgerAdoptionError({ cause })
    );

// Order matters: the account's rows go first so a later failure leaves this ledger whole and retryable; the local wipe
// runs while the sync gate is shut so triggers don't queue tombstones for discarded rows; only then does the gate open
// and the backlog queue (`enqueueAllForSync` warns about this ordering).
export const runAdoption = Effect.fn("LedgerAdoption.runAdoption")(function* runAdoption(
    db: Database,
    engine: AdoptionEngine | null,
    actions: AdoptionActions,
    accountId?: string
) {
    yield* runWipes(engine, actions, accountId);
    yield* startSync(db, actions, accountId);
});

/**
 * Whether what is here was here before this account. A profile it made without a connection is its own, however late it
 * gets to the server, so what it erased meanwhile stays erased there too.
 */
const isBrought = Effect.fn("LedgerAdoption.isBrought")(function* isBrought(db: Database, accountId: string) {
    // Personal can be confirmed after a profile already made for the account, and then that one looks older.
    if ((yield* adoptedAccount(db)) === accountId || (yield* awaitedMaker(db)) === accountId) {
        return false;
    }
    const profileId = activeProfileId();
    if (profileId === undefined || (yield* adoptedAccount(profileRegistry())) !== accountId) {
        return true;
    }
    const [row] = yield* query(() => profileRegistry().select().from(profiles).where(eq(profiles.id, profileId)));
    return row === undefined || row.dateCreated.getTime() <= ((yield* Meta.get(profileRegistry(), "broughtAt")) ?? 0);
});

export const completeAdoption = Effect.fn("LedgerAdoption.completeAdoption")(function* completeAdoption(
    db: Database,
    engine: AdoptionEngine | null,
    actions: AdoptionActions,
    accountId: string,
    persistMarker: (target: Database, subject: string) => ReturnType<typeof markAdopted> = markAdopted
) {
    // One made for this account has nobody's queue in it, and the reset would take its maker's name off.
    const before = (yield* awaitedMaker(db)) === accountId ? Effect.void : prepareAccountAdoption(db, accountId);
    if (yield* isBrought(db, accountId)) {
        yield* Meta.set(db, "broughtAt", yield* Clock.currentTimeMillis);
    }
    const beforeWipe = before.pipe(
        Effect.mapError((cause) => new AdoptionEngineError({ cause, operation: "replace" }))
    );
    yield* runWipes(engine, actions, accountId, beforeWipe);
    yield* startSync(db, actions, accountId, { before, mark: persistMarker(db, accountId) });
});

/**
 * A yes to syncing. Reading the marker first keeps the resume from racing the gate, which only runs for an account
 * that is not settled; there the yes alone lets reconciliation proceed, while a settled account (a lapsed Pro who
 * turned sync off, a region that changed after adopting) would otherwise wait forever.
 */
export const optInFreeSync = Effect.fn("LedgerAdoption.optInFreeSync")(function* optInFreeSync(
    db: Database,
    engine: AdoptionEngine | null,
    accountId: string | null
) {
    if (accountId === null) {
        return;
    }
    const settled = (yield* adoptedAccount(db)) === accountId;
    yield* Meta.set(db, "freeSyncOptIn", accountId);
    if (!settled) {
        return;
    }
    yield* runAdoption(db, engine, RESUME_ADOPTION, accountId);
});
