import * as Effect from "effect/Effect";

import { clearCalculatorProfiles } from "@/data/calculator-profiles";
import { clearResidue, EraseResidueError } from "@/data/erased-traces";
import type { ResidueStores } from "@/data/erased-traces";
import type { Database } from "@/db/client";

import { photoFiles } from "./photo-storage";
import { clearSpotlight } from "./spotlight";

export const RESIDUE_STORES: ResidueStores = {
    clearCalculator: clearCalculatorProfiles.pipe(Effect.mapError((cause) => new EraseResidueError({ cause }))),
    clearSpotlight,
    removePhoto: photoFiles.remove,
};

/** What an erase left owed here: the app closed on it, or another device erased and this one only pulled it. */
export const finishErase = (db: Database) =>
    clearResidue(db, RESIDUE_STORES).pipe(
        Effect.catchCause((cause) => Effect.logWarning("[outlayr] erase not cleaned up", cause))
    );
