import { isNotNull } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { profiles } from "@/db/schema";
import { activeProfileId } from "@/lib/active-profile";
import { isSharedLedger } from "@/lib/joined-profiles";

import { openProfileLedger, profileLedgerIds } from "./profile-ledger-files";
import { profileRegistry } from "./profile-registry";

/**
 * Every ledger of this phone that stays, but the open one when that is a profile's. All of them, or it fails. Goes by
 * the files: one can wait for an account that is not signed in, and then no list has it.
 */
export const openKept = Effect.gen(function* open() {
    const registry = profileRegistry();
    const deleted = yield* Effect.try(() =>
        registry.select({ id: profiles.id }).from(profiles).where(isNotNull(profiles.deletedAt)).all()
    );
    const going = new Set(deleted.flatMap(({ id }) => (isSharedLedger(id) ? [] : [id])));
    const ids = (yield* Effect.try(profileLedgerIds)).filter((id) => id !== activeProfileId() && !going.has(id));
    return [registry, ...(yield* Effect.all(ids.map((id) => openProfileLedger(id))))];
});
