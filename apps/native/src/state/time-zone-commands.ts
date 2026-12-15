import { setHomeTimeZone } from "@/data/settings-core";
import { dismissTravelZone } from "@/data/travel-zone";
import type { Database } from "@/db/client";

import { createCommand } from "./atom-command";

export const setHomeTimeZoneCommand = createCommand({
    execute: (input: { db: Database; zone: string }) => setHomeTimeZone(input.db, input.zone),
    label: "settings:set-home-time-zone",
});

export const dismissTravelZoneCommand = createCommand({
    execute: (input: { db: Database; device: string }) => dismissTravelZone(input.db, input.device),
    label: "log:dismiss-travel-zone",
});
