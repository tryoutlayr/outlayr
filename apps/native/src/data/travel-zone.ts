import { useCalendars } from "expo-localization";

import type { Database } from "@/db/client";
import { travelZone } from "@/domain/travel-zone";
import { activeProfileId } from "@/lib/active-profile";
import { useJoinedProfiles } from "@/lib/joined-profiles";

import { useMeta } from "./app-meta";
import { Meta } from "./app-meta-core";
import { HOME_ZONE_DAYS, useLedgerZone } from "./ledger-zone";
import { useNow } from "./use-now";

export function useTravelZone(db: Database): { device: string; home: string } | null {
    const { timeZone: home } = useLedgerZone(db);
    const device = useCalendars()[0]?.timeZone ?? null;
    const dismissed = useMeta(db, "travelZoneDismissed");
    const active = activeProfileId();
    const joined = useJoinedProfiles().some(({ profileId }) => profileId === active);
    const now = useNow();
    if (!HOME_ZONE_DAYS || home === null || device === dismissed || joined) {
        return null;
    }
    const suggestion = travelZone(home, device, now);
    return suggestion === null ? null : { device: suggestion, home };
}

export const dismissTravelZone = (db: Database, device: string) => Meta.set(db, "travelZoneDismissed", device);
