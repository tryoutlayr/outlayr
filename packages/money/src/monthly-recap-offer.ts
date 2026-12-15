import { DEVICE_ZONE, zonedCalendar } from "./zoned-calendar";
import type { LedgerZone } from "./zoned-calendar";

export const RECAP_OFFER_MIN_ENTRIES = 5;
export const RECAP_OFFER_MIN_DAYS = 3;

const RECAP_ROW_DAYS = 7;

// Year and month as one number (202611), so a time zone change cannot move the mark into another month.
export function recapOfferMark(month: Date, zone = DEVICE_ZONE): number {
    const parts = zonedCalendar(zone).parts(month.getTime());
    return parts.year * 100 + parts.month + 1;
}

export function recapMonthKey(month: Date, zone = DEVICE_ZONE): string {
    const parts = zonedCalendar(zone).parts(month.getTime());
    return `${parts.year}-${String(parts.month + 1).padStart(2, "0")}`;
}

export function previousMonth(now: Date, zone = DEVICE_ZONE): Date {
    const { firstOfMonth, shiftMonthStart } = zonedCalendar(zone);
    return shiftMonthStart(firstOfMonth(now), -1);
}

export function recapRowVisible(now: Date, zone = DEVICE_ZONE): boolean {
    return zonedCalendar(zone).parts(now.getTime()).date <= RECAP_ROW_DAYS;
}

/** The month to recap when the offer may open now, or null. Opens once per month, in the first week only. */
export function monthlyRecapOfferMonth({
    blocked,
    locked,
    now,
    seen,
    zone,
}: {
    blocked: boolean;
    locked: boolean;
    now: Date;
    seen: number;
    zone?: LedgerZone;
}): Date | null {
    if (blocked || !locked || !recapRowVisible(now, zone)) {
        return null;
    }
    const month = previousMonth(now, zone);
    return seen < recapOfferMark(month, zone) ? month : null;
}

export function recapOfferWorthShowing(recap: { daysLogged: number; entries: number }): boolean {
    return recap.entries >= RECAP_OFFER_MIN_ENTRIES && recap.daysLogged >= RECAP_OFFER_MIN_DAYS;
}
