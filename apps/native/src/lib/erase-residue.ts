import { isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { clearCalculatorProfiles } from "@/data/calculator-profiles";
import { clearResidue, EraseResidueError } from "@/data/erased-traces";
import type { ResidueStores } from "@/data/erased-traces";
import { profileLedgerExists } from "@/data/profile-ledger-files";
import { profileRegistry } from "@/data/profile-registry";
import { closeDatabase, openDatabase } from "@/db/client";
import type { Database } from "@/db/client";
import { profiles } from "@/db/schema";
import { databaseNameFor, parseProfileId } from "@/domain/profiles";

import { activeProfileId } from "./active-profile";
import { clearSharedFiles } from "./data-transfer";
import { joinedProfiles } from "./joined-profiles";
import { photoFiles } from "./photo-storage";
import { emptySpotlight } from "./spotlight";

const failed = (cause: unknown) => new EraseResidueError({ cause });

const otherProfiles = () => [
    ...profileRegistry().select({ id: profiles.id }).from(profiles).where(isNull(profiles.deletedAt)).all(),
    ...joinedProfiles().map(({ profileId }) => ({ id: profileId })),
];

const openKept = Effect.gen(function* open() {
    const ids = (yield* Effect.try({ catch: failed, try: otherProfiles })).flatMap(({ id }) => {
        const known = parseProfileId(id);
        return known !== undefined && known !== activeProfileId() && profileLedgerExists(known) ? [known] : [];
    });
    const opened = yield* Effect.all(
        ids.map((id) =>
            Effect.acquireRelease(Effect.try({ catch: failed, try: () => openDatabase(databaseNameFor(id)) }), (db) =>
                closeDatabase(db).pipe(Effect.ignore)
            )
        )
    );
    return [profileRegistry(), ...opened];
});

export const RESIDUE_STORES: ResidueStores = {
    clearCalculator: clearCalculatorProfiles.pipe(Effect.mapError(failed)),
    clearExports: Effect.try({ catch: failed, try: clearSharedFiles }),
    clearSpotlight: emptySpotlight().pipe(Effect.mapError(failed)),
    openKept,
    removePhoto: photoFiles.remove,
};

/** What an erase left owed here: the app closed on it, or another device erased and this one only pulled it. */
export const finishErase = (db: Database) =>
    clearResidue(db, RESIDUE_STORES).pipe(
        Effect.catchCause((cause) => Effect.logWarning("[outlayr] erase not cleaned up", cause))
    );
