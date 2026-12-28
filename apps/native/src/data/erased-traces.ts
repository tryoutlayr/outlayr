import { like } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";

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
    "dayZone",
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

/** Kept with the rows' own transaction, so a file outlives its row only until the next clean up. */
export const noteResidue = Effect.fn("ErasedTraces.noteResidue")(function* noteResidue(
    db: Database,
    photos: readonly string[]
) {
    const owed = yield* Meta.get(db, "eraseResidue");
    yield* Meta.set(db, "eraseResidue", [...new Set([...owed, ...photos])]);
});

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
const isNamed = (db: Database, name: string) =>
    Effect.tryPromise({
        catch: (cause) => new EraseResidueError({ cause }),
        try: async () => {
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
            return false;
        },
    });

export interface ResidueStores {
    readonly clearCalculator: Effect.Effect<void, EraseResidueError>;
    readonly clearSpotlight: () => Effect.Effect<void>;
    readonly removePhoto: (name: string) => void;
}

/** Clears what a transaction can't. It stays owed until all of it is gone, however often the app closes first. */
export const clearResidue = Effect.fn("ErasedTraces.clearResidue")(function* clearResidue(
    db: Database,
    stores: ResidueStores
) {
    if (!(yield* Meta.has(db, "eraseResidue"))) {
        return;
    }
    const photos = yield* Meta.get(db, "eraseResidue");
    // First: a stale index answers a search of the whole phone with erased notes.
    yield* stores.clearSpotlight();
    yield* stores.clearCalculator;
    for (const name of photos) {
        if (!(yield* isNamed(db, name))) {
            yield* Effect.try({
                catch: (cause) => new EraseResidueError({ cause }),
                try: () => stores.removePhoto(name),
            });
        }
    }
    yield* Meta.remove(db, ["eraseResidue"]);
});
