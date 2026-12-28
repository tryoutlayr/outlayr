import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import { isUsedSince, putBackStarters, reviveProfile } from "@/data/erased-profiles";
import { emptiedAt, EraseResidueError, forgetTraces, isBroughtSince } from "@/data/erased-traces";
import { reopenDrains } from "@/data/pending-writes";
import { knowsErase, profileRegistry } from "@/data/profile-registry";
import type { Database } from "@/db/client";
import { profiles } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { activeProfileId } from "@/lib/active-profile";
import { isJoinedProfile } from "@/lib/joined-profiles";

import { enter, settleLedger, withRollback } from "./profiles-commands";

/** When the open profile went with an erase, on this phone's clock. Null while it is one to stay in. */
const goneSince = Effect.fn("LeaveErasedProfile.goneSince")(function* goneSince(db: Database, id: string) {
    const registry = profileRegistry();
    const [row] = yield* Effect.tryPromise(() => registry.select().from(profiles).where(eq(profiles.id, id)));
    // Personal does not sync from here, so mostly the profile's own ledger is the one that heard of it.
    const heard = yield* emptiedAt(db);
    if (row === undefined) {
        return null;
    }
    if (row.deletedAt !== null) {
        const since = Math.max(heard, yield* emptiedAt(registry));
        return row.name === "" && since > 0 ? since : null;
    }
    // One this phone gave back stays, and is as old as that. So does one that was here before the person signed in.
    return row.dateCreated.getTime() < heard && !(yield* isBroughtSince(db, heard)) ? heard : null;
});

/**
 * Goes back to Personal when an erase, mostly on another device, took the profile open here. Its ledger is deleted from
 * there. If the person wrote in it since, it stays, as a profile with only that.
 */
export const leaveErasedProfile = Effect.fn("LeaveErasedProfile.leave")(
    function* leaveErasedProfile(db: Database) {
        const id = activeProfileId();
        if (id === undefined || isJoinedProfile(id)) {
            return;
        }
        const since = yield* goneSince(db, id);
        if (since !== null) {
            if (!(yield* isUsedSince(db, since))) {
                // Files what was captured here, which can be the first thing in it since.
                yield* settleLedger(db);
                if (!(yield* isUsedSince(db, since))) {
                    yield* withRollback(enter(undefined));
                    return;
                }
                yield* Effect.sync(reopenDrains);
            }
            // One made offline had never synced, and the sync takes such a ledger for one the erase did not reach.
            yield* transaction(db, forgetTraces(db, since), (cause) => new EraseResidueError({ cause }));
            yield* reviveProfile(profileRegistry(), id, yield* Meta.get(db, "erasedSeen"));
        }
        // Also in one given back before it was open: only its own sync empties it.
        if (yield* knowsErase(db)) {
            yield* putBackStarters(db);
        }
    },
    Effect.catchCause((cause) => Effect.logWarning("[outlayr] erased profile not left", cause))
);
