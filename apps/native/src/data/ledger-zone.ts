import { ledgerZoneName } from "@outlayr/money/ledger-zone";
import { DEVICE_ZONE, namedZone } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";

import type { Database } from "@/db/client";

import { useMeta } from "./app-meta";
import { Meta } from "./app-meta-core";

// Reads and writes must switch calendars together.
export const HOME_ZONE_DAYS = false;

export function resolveLedgerZone(
    homeTimeZone: string | null,
    timeZone: string | null,
    enabled = HOME_ZONE_DAYS
): LedgerZone {
    if (!enabled) {
        return DEVICE_ZONE;
    }
    const name = ledgerZoneName(homeTimeZone, timeZone);
    return name === null ? DEVICE_ZONE : (namedZone(name) ?? DEVICE_ZONE);
}

export const ledgerZoneOf = Effect.fn("LedgerZone.of")(function* ledgerZoneOf(db: Database) {
    if (!HOME_ZONE_DAYS) {
        return DEVICE_ZONE;
    }
    return resolveLedgerZone(yield* Meta.get(db, "homeTimeZone"), yield* Meta.get(db, "timeZone"));
});

export function useLedgerZone(db: Database | null) {
    const home = useMeta(HOME_ZONE_DAYS ? db : null, "homeTimeZone");
    const mirrored = useMeta(HOME_ZONE_DAYS ? db : null, "timeZone");
    return resolveLedgerZone(home, mirrored);
}
