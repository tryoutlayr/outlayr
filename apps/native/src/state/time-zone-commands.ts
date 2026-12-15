import * as Effect from "effect/Effect";

import { setHomeTimeZone } from "@/data/settings-core";
import { dismissTravelZone } from "@/data/travel-zone";
import type { Database } from "@/db/client";
import { activeLedgerIsJoined } from "@/lib/joined-profiles";

import { createCommand } from "./atom-command";

export const setHomeTimeZoneCommand = createCommand({
    // The server accepts a member's settings writes, so the phone keeps the owner's zone the owner's.
    execute: (input: { db: Database; zone: string }) =>
        activeLedgerIsJoined() ? Effect.void : setHomeTimeZone(input.db, input.zone),
    label: "settings:set-home-time-zone",
});

export const dismissTravelZoneCommand = createCommand({
    execute: (input: { db: Database; device: string }) => dismissTravelZone(input.db, input.device),
    label: "log:dismiss-travel-zone",
});
