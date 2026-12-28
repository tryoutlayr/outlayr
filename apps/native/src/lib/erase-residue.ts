import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import { clearCalculatorProfiles } from "@/data/calculator-profiles";
import { clearResidue, EraseResidueError } from "@/data/erased-traces";
import type { ResidueStores } from "@/data/erased-traces";
import { openKept } from "@/data/kept-ledgers";
import { dropOutcomesUntil } from "@/data/ori-outcomes-core";
import { profileRegistry } from "@/data/profile-registry";
import type { Database } from "@/db/client";

import { clearSharedFiles } from "./data-transfer";
import { photoFiles } from "./photo-storage";
import { emptySpotlight } from "./spotlight";

const failed = (cause: unknown) => new EraseResidueError({ cause });

/** An erase asked for here drops them itself, once the chats are gone. This is for one this phone only heard of. */
const clearOutcomes = Effect.fn("EraseResidue.clearOutcomes")(function* clearOutcomes(db: Database, until: number) {
    const registry = profileRegistry();
    const owner = yield* Meta.get(registry, "ledgerAdoption");
    const owed = yield* Meta.get(registry, "oriChatErasures");
    if (owner === null || owed.some(({ userId }) => userId === owner)) {
        return;
    }
    for (const ledger of new Set([db, ...(yield* openKept)])) {
        yield* dropOutcomesUntil(ledger, owner, until);
    }
}, Effect.scoped);

export const residueStores = (db: Database): ResidueStores => ({
    clearCalculator: clearCalculatorProfiles.pipe(Effect.mapError(failed)),
    clearExports: Effect.try({ catch: failed, try: clearSharedFiles }),
    clearOutcomes: (until) => clearOutcomes(db, until).pipe(Effect.mapError(failed)),
    clearSpotlight: emptySpotlight().pipe(Effect.mapError(failed)),
    listPhotos: photoFiles.list,
    // The open one too, which can be a profile's while the photos were Personal's.
    openKept: openKept.pipe(
        Effect.map((kept) => [db, ...kept]),
        Effect.mapError(failed)
    ),
    removePhoto: photoFiles.remove,
});

/** What an erase left owed here: the app closed on it, or another device erased and this one only pulled it. */
export const finishErase = Effect.fn("EraseResidue.finish")(function* finishErase(db: Database) {
    for (const owing of new Set([db, profileRegistry()])) {
        yield* clearResidue(owing, residueStores(db)).pipe(
            Effect.catchCause((cause) => Effect.logWarning("[outlayr] erase not cleaned up", cause))
        );
    }
});
