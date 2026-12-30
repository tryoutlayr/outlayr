import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import type { Database } from "@/db/client";

import { eraseLedger } from "./erase-core";
import type { EraseScope } from "./erase-core";
import { clearErasedPhotos } from "./erased-traces";
import type { ResidueStores } from "./erased-traces";

export type { EraseScope } from "./erase-core";

/** What `eraseLedger` does not reach. Injected, because their native modules can't load under node tests. */
export type EraseStores = Pick<ResidueStores, "clearSpotlight" | "openKept" | "removePhoto">;

// Spotlight is cleared even when photos refuse to go: a stale index answers device-wide search with erased notes, a
// worse residue than orphaned files. The failure is reported after both, so the screen shows a partial erase, and the
// photos stay on the list of what is owed.
export const eraseData = Effect.fn("Erase.eraseData")(function* eraseData(
    db: Database,
    scope: EraseScope,
    stores: EraseStores
) {
    yield* eraseLedger(db, scope);
    const photos = yield* Effect.exit(clearErasedPhotos(db, stores));
    yield* stores.clearSpotlight;
    if (Exit.isFailure(photos)) {
        return yield* photos;
    }
});
