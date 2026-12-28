import { like } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";

import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";

import { Meta } from "./app-meta-core";
import type { MetaName } from "./app-meta-registry";
import { photoFileName } from "./photo-store-core";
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

/** Kept with the rows' own transaction, so a file outlives its row only until the next clean up. */
export const noteResidue = Effect.fn("ErasedTraces.noteResidue")(function* noteResidue(
    db: Database,
    photos: readonly string[]
) {
    const owed = yield* Meta.get(db, "eraseResidue");
    yield* Meta.set(db, "eraseResidue", [...new Set([...owed, ...photos])]);
});

export type WipeCheck = Effect.Success<ReturnType<typeof unlessWiped>>;

/** When the person last had everything here erased, on this phone or on another. */
export const emptiedAt = (db: Database) =>
    Effect.zipWith(Meta.get(db, "wipedAt"), Meta.get(db, "erasedSeen"), (here, elsewhere) => Math.max(here, elsewhere));

/** Taken before rows are asked for, and run with their write: what left the server before an erase must not land. */
export const unlessWiped = (db: Database) =>
    Effect.map(Meta.get(db, "wipedAt"), (before) =>
        Effect.flatMap(Meta.get(db, "wipedAt"), (wipedAt) =>
            wipedAt === before ? Effect.void : Effect.fail(failed("The ledger was erased while these rows came"))
        )
    );

export const forgetTraces = Effect.fn("ErasedTraces.forget")(function* forgetTraces(db: Database, erasedAt: number) {
    const waiting = yield* Meta.get(db, "autologWaiting");
    yield* Meta.set(
        db,
        "autologWaiting",
        waiting.filter(({ date }) => date >= erasedAt)
    );
    yield* Meta.remove(db, TRACES);
    yield* noteResidue(db, []);
});

const isUri = Schema.is(Schema.String);

const PHOTO_SPECS = SYNCED_TABLES.flatMap((table) => SYNCED_SPECS[table].photos ?? []);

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
    readonly clearSpotlight: Effect.Effect<void, EraseResidueError>;
    /** The other ledgers of this phone that stay. All of them, or it fails. */
    readonly openKept: Effect.Effect<readonly Database[], EraseResidueError, Scope.Scope>;
    readonly removePhoto: (name: string) => void;
}

const clearPhotos = Effect.fn("ErasedTraces.clearPhotos")(function* clearPhotos(
    db: Database,
    { openKept, removePhoto }: ResidueStores
) {
    const photos = yield* Meta.get(db, "eraseResidue");
    if (photos.length === 0) {
        return;
    }
    const ledgers = [db, ...(yield* openKept)];
    for (const name of photos) {
        if (!(yield* isNamed(ledgers, name))) {
            yield* Effect.try({ catch: failed, try: () => removePhoto(name) });
        }
    }
}, Effect.scoped);

/** Clears what a transaction can't. It stays owed until all of it is gone, however often the app closes first. */
export const clearResidue = Effect.fn("ErasedTraces.clearResidue")(function* clearResidue(
    db: Database,
    stores: ResidueStores
) {
    // In its turn among the writes: they share one connection, which shows an erase that can still fail.
    if (!(yield* transaction(db, Meta.has(db, "eraseResidue"), failed))) {
        return;
    }
    // Each goes as far as it can, so one that is refused does not keep the others.
    const steps = [stores.clearSpotlight, stores.clearCalculator, stores.clearExports, clearPhotos(db, stores)];
    const done = yield* Effect.all(steps.map((step) => Effect.exit(step)));
    yield* Exit.asVoidAll(done);
    yield* Meta.remove(db, ["eraseResidue"]);
});
