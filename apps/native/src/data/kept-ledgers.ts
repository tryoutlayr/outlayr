import { isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { profiles } from "@/db/schema";
import { parseProfileId } from "@/domain/profiles";
import { activeProfileId } from "@/lib/active-profile";
import { joinedProfiles } from "@/lib/joined-profiles";

import { openProfileLedger, profileLedgerExists } from "./profile-ledger-files";
import { profileRegistry } from "./profile-registry";

const otherProfiles = () => [
    ...profileRegistry().select({ id: profiles.id }).from(profiles).where(isNull(profiles.deletedAt)).all(),
    ...joinedProfiles().map(({ profileId }) => ({ id: profileId })),
];

/** Every ledger of this phone that stays, but the open one when that is a profile's. All of them, or it fails. */
export const openKept = Effect.gen(function* open() {
    const ids = (yield* Effect.try(otherProfiles)).flatMap(({ id }) => {
        const known = parseProfileId(id);
        return known !== undefined && known !== activeProfileId() && profileLedgerExists(known) ? [known] : [];
    });
    return [profileRegistry(), ...(yield* Effect.all(ids.map((id) => openProfileLedger(id))))];
});
