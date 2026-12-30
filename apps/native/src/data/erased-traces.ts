import { isNotNull, like } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";

import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import type { PendingWrite } from "@/lib/queue-file";

import { Meta } from "./app-meta-core";
import type { MetaName } from "./app-meta-registry";
import { inboundEntryId } from "./inbound-entry-id";
import { photoFileName } from "./photo-store-core";
import type { StoredPhoto } from "./photo-store-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";

/**
 * What this device keeps about the person's money beside the synced rows. A choice about the app stays, and so do the
 * count of the free plan and the guard against filing a captured purchase twice.
 */
const TRACES = [
    "autologNudge",
    "csvImport",
    "enrichmentOutbox",
    "exploreSelection",
    "lastTransactionAccount",
    "lastTransferFeeCategory",
    "lastWalletEntry",
    "logoBackfillRetries",
    "logoCandidates",
    "logoDismissals",
    "merchantBook",
    "moneyManagerImport",
    "notificationDebts",
    "notificationTexts",
    "onboardingPath",
    "onboardingPicks",
    "onboardingWaitingAccounts",
    "oriTodayDismissed",
    "payVaries",
    "pdfImport",
    "repricedSubscriptions",
    "runwayAccounts",
    "runwayGoals",
    "walletCards",
] as const satisfies readonly MetaName[];

export class EraseResidueError extends Schema.TaggedError<EraseResidueError>()("EraseResidueError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new EraseResidueError({ cause });

const isUri = Schema.is(Schema.String);

/** Kept with the rows' own transaction, so a file outlives its row only until the next clean up. */
export const noteErasedPhotos = Effect.fn("ErasedTraces.notePhotos")(function* noteErasedPhotos(
    db: Database,
    uris: readonly unknown[]
) {
    const names = uris.filter(isUri).map(photoFileName);
    if (names.length > 0) {
        const owed = yield* Meta.get(db, "erasedPhotos");
        yield* Meta.set(db, "erasedPhotos", [...new Set([...owed, ...names])]);
    }
});

/** When a capture was made or asked for, on this phone's clock. Null for one from the server an older build queued. */
export const capturedAt = (write: PendingWrite) =>
    write.queuedAt ?? (inboundEntryId(write.id) === null ? write.date : null);

export type WipeCheck = Effect.Success<ReturnType<typeof unlessWiped>>;

/** When the person last had everything here erased, on this phone or on another, by this phone's clock. */
export const emptiedAt = (db: Database) =>
    Effect.zipWith(Meta.get(db, "wipedAt"), Meta.get(db, "erasedHere"), (here, elsewhere) => Math.max(here, elsewhere));

/** Whether an erase covers it. For one from the server its own clock is exact, and this phone's is not. */
const predates = (write: PendingWrite, { emptied, seen }: { readonly emptied: number; readonly seen: number }) =>
    (capturedAt(write) ?? Infinity) < emptied || (write.receivedAt ?? Infinity) < seen;

/** Whether what is here got to the account after an erase elsewhere, with a guest who signed in or a backup. */
export const isBroughtSince = Effect.fn("ErasedTraces.isBroughtSince")(function* isBroughtSince(
    db: Database,
    until: number
) {
    return ((yield* Meta.get(db, "broughtAt")) ?? 0) >= until;
});

export const isErasedCapture = Effect.fn("ErasedTraces.isErasedCapture")(function* isErasedCapture(
    db: Database,
    write: PendingWrite
) {
    const isBrought = yield* isBroughtSince(db, yield* Meta.get(db, "erasedHere"));
    const emptied = yield* isBrought ? Meta.get(db, "wipedAt") : emptiedAt(db);
    return predates(write, { emptied, seen: yield* Meta.get(db, "erasedSeen") });
});

/** Taken before rows are asked for, and run with their write: what left the server before an erase must not land. */
export const unlessWiped = (db: Database) =>
    Effect.map(Meta.get(db, "wipedAt"), (before) =>
        Effect.flatMap(Meta.get(db, "wipedAt"), (wipedAt) =>
            wipedAt === before ? Effect.void : Effect.fail(failed("The ledger was erased while these rows came"))
        )
    );

/** `until` is on this phone's clock. */
export const forgetTraces = Effect.fn("ErasedTraces.forget")(function* forgetTraces(db: Database, until: number) {
    const waiting = yield* Meta.get(db, "autologWaiting");
    const seen = yield* Meta.get(db, "erasedSeen");
    yield* Meta.set(
        db,
        "autologWaiting",
        waiting.filter((write) => !predates(write, { emptied: until, seen }))
    );
    yield* Meta.remove(db, TRACES);
    // Never the same number twice, so a clean up that ends now does not end this one's.
    yield* Meta.set(
        db,
        "eraseResidue",
        Math.max(yield* Clock.currentTimeMillis, (yield* Meta.get(db, "eraseResidue")) + 1)
    );
});

const PHOTO_SPECS = SYNCED_TABLES.flatMap((table) => SYNCED_SPECS[table].photos ?? []);

const photosIn = Effect.fn("ErasedTraces.photosIn")(function* photosIn(ledger: Database) {
    const uris: unknown[] = [];
    for (const { imageUri, table } of PHOTO_SPECS) {
        const rows = yield* Effect.tryPromise({
            catch: failed,
            try: () => ledger.select({ imageUri }).from(table).where(isNotNull(imageUri)),
        });
        uris.push(...rows.map((row) => row.imageUri));
    }
    return uris.filter(isUri);
});

/** Writes down in `db` every photo file of a ledger that goes, and those it had still to clear itself. */
export const notePhotosIn = Effect.fn("ErasedTraces.notePhotosIn")(function* notePhotosIn(
    db: Database,
    ledger: Database
) {
    const uris = [...(yield* Meta.get(ledger, "erasedPhotos")), ...(yield* photosIn(ledger))];
    yield* transaction(db, noteErasedPhotos(db, uris), failed);
});

/** Two rows can name one file, and one of them may be from after the erase. */
const isNamed = (ledgers: readonly Database[], name: string) =>
    Effect.tryPromise({
        catch: failed,
        try: async () => {
            for (const db of ledgers) {
                for (const { id, imageUri, table } of PHOTO_SPECS) {
                    // oxlint-disable-next-line no-await-in-loop -- one SQLite connection answers one read at a time
                    const rows = await db
                        .select({ id, imageUri })
                        .from(table)
                        .where(like(imageUri, `%${name}`));
                    if (rows.some((row) => isUri(row.imageUri) && photoFileName(row.imageUri) === name)) {
                        return true;
                    }
                }
            }
            return false;
        },
    });

export interface ResidueStores {
    readonly clearCalculator: Effect.Effect<void, EraseResidueError>;
    /** Files made to be shared: a backup holds everything that was erased. */
    readonly clearExports: Effect.Effect<void, EraseResidueError>;
    /** What became of Ori's changes, in every ledger of this phone, up to a moment on its clock. */
    readonly clearOutcomes: (until: number) => Effect.Effect<void, EraseResidueError>;
    readonly clearSpotlight: Effect.Effect<void, EraseResidueError>;
    readonly listPhotos: () => readonly StoredPhoto[];
    /** The other ledgers of this phone that stay. All of them, or it fails. */
    readonly openKept: Effect.Effect<readonly Database[], EraseResidueError, Scope.Scope>;
    readonly removePhoto: (name: string) => void;
}

/** Takes each file off the list in one write with the look for who still names it, which the next erase can change. */
export const clearErasedPhotos = Effect.fn("ErasedTraces.clearPhotos")(function* clearErasedPhotos(
    db: Database,
    { openKept, removePhoto }: Pick<ResidueStores, "openKept" | "removePhoto">
) {
    const photos = yield* transaction(db, Meta.get(db, "erasedPhotos"), failed);
    if (photos.length === 0) {
        return;
    }
    const ledgers = [db, ...(yield* openKept)];
    for (const name of photos) {
        yield* transaction(
            db,
            Effect.gen(function* clear() {
                if (!(yield* isNamed(ledgers, name))) {
                    yield* Effect.try({ catch: failed, try: () => removePhoto(name) });
                }
                const owed = yield* Meta.get(db, "erasedPhotos");
                yield* Meta.set(
                    db,
                    "erasedPhotos",
                    owed.filter((other) => other !== name)
                );
            }),
            failed
        );
    }
}, Effect.scoped);

/**
 * A profile deleted long ago took the names of its photos with it, so what no ledger names goes too. Not a file made
 * since: it is written when picked and named only when saved.
 */
const clearOrphanPhotos = Effect.fn("ErasedTraces.clearOrphans")(function* clearOrphanPhotos(
    db: Database,
    { listPhotos, openKept, removePhoto }: Pick<ResidueStores, "listPhotos" | "openKept" | "removePhoto">
) {
    const until = yield* emptiedAt(db);
    const named = new Set<string>();
    for (const ledger of [db, ...(yield* openKept)]) {
        for (const uri of yield* photosIn(ledger)) {
            named.add(photoFileName(uri));
        }
    }
    yield* Effect.try({
        catch: failed,
        try: () => {
            for (const { modifiedAt, name } of listPhotos()) {
                if (modifiedAt < until && !named.has(name)) {
                    removePhoto(name);
                }
            }
        },
    });
}, Effect.scoped);

/** In its turn among the writes: they share one connection, which shows an erase that can still fail. */
export const owedResidue = (db: Database) =>
    transaction(
        db,
        Effect.all({ erase: Meta.get(db, "eraseResidue"), photos: Meta.get(db, "erasedPhotos") }),
        failed
    ).pipe(Effect.map(({ erase, photos }) => ({ erase, isOwed: erase !== 0 || photos.length > 0 })));

/** Clears what a transaction can't. It stays owed until all of it is gone, however often the app closes first. */
export const clearResidue = Effect.fn("ErasedTraces.clearResidue")(function* clearResidue(
    db: Database,
    stores: ResidueStores
) {
    const { erase, isOwed } = yield* owedResidue(db);
    if (!isOwed) {
        return;
    }
    const rest =
        erase === 0
            ? []
            : [
                  stores.clearSpotlight,
                  stores.clearCalculator,
                  stores.clearExports,
                  clearOrphanPhotos(db, stores),
                  Effect.flatMap(emptiedAt(db), stores.clearOutcomes),
              ];
    // Each goes as far as it can, so one that is refused does not keep the others.
    const [photos, ...others] = yield* Effect.all(
        [clearErasedPhotos(db, stores), ...rest].map((step) => Effect.exit(step))
    );
    if (others.every(Exit.isSuccess)) {
        yield* transaction(
            db,
            Effect.gen(function* finish() {
                // Another erase can have come meanwhile, and what it left is not cleared.
                if ((yield* Meta.get(db, "eraseResidue")) === erase) {
                    yield* Meta.remove(db, ["eraseResidue"]);
                }
            }),
            failed
        );
    }
    yield* Exit.asVoidAll([...(photos === undefined ? [] : [photos]), ...others]);
});
