import * as Effect from "effect/Effect";

import { canonicalUsd } from "./canonical-usd";
import { utcDateString } from "./dates";
import type { EntryRateType, RateLookup } from "./rates";
import { RECURRING_TYPE, anchorDayOf, nextLandingStep } from "./recurrence";
import { uuidV5 } from "./uuid5";
import { DEVICE_ZONE, zonedCalendar } from "./zoned-calendar";
import type { LedgerZone } from "./zoned-calendar";

// Never change: a different namespace gives upgraded devices different ids for occurrences the others already hold.
const OCCURRENCE_NAMESPACE = "0f2b9f1e-6d3a-4c58-9a71-2c8f5d6e4b31";

// The same instant always yields the same id. Different wall clocks may still put a step on different UTC days.
export function occurrenceId(parentLocalId: string, holding: Date): string {
    return uuidV5(`${parentLocalId}:${utcDateString(holding.getTime())}`, OCCURRENCE_NAMESPACE);
}

export const occurrenceFeeId = (occurrence: string) => uuidV5(`${occurrence}:fee`, OCCURRENCE_NAMESPACE);

export function recurrenceRateType(rateType: string | null | undefined): EntryRateType {
    if (rateType === "custom") {
        return "custom";
    }
    if (rateType === "eur_reference") {
        return "eur_reference";
    }
    return "official";
}

interface OccurrenceSource {
    accountId: string | null;
    amount: number;
    categoryId: string | null;
    currency: string | null;
    customColor: string | null;
    date: Date;
    details: string | null;
    emoji: string | null;
    exchangeRateType: string | null;
    icon: string | null;
    id: string;
    imageColor: string | null;
    imageKey: string | null;
    imageUri: string | null;
    income: boolean;
    note: string;
    occurrencePeriod?: string | null;
    onceRecurring: boolean;
    recurringAnchorDay: number | null;
    recurringCoefficient: number;
    recurringEndDate: Date | null;
    recurringType: number;
    reminderLeadDays: number | null;
}

// Only the suffix is unique. The writer's landing instant and creation stamp can differ across devices.
export function occurrenceSlot(period: string) {
    return period.slice(period.indexOf("|") + 1);
}

export function readOccurrencePeriod(period: string | null | undefined) {
    if (!period?.includes("|")) {
        return null;
    }
    const [date, created, anchor] = period.slice(0, period.indexOf("|")).split(":").map(Number);
    const [rule, start, ordinal, ...parent] = occurrenceSlot(period)
        .replace(/^fee\//, "")
        .split("/");
    const step = Number(ordinal);
    const root = parent.join("/");
    return root && Number.isSafeInteger(step) && step > 0 ? { anchor, created, date, root, rule, start, step } : null;
}

export function feePeriod(period: string) {
    const cut = period.indexOf("|") + 1;
    return cut === 0 ? period : `${period.slice(0, cut)}fee/${period.slice(cut)}`;
}

export function occurrenceRule(
    source: Pick<
        OccurrenceSource,
        "recurringType" | "recurringCoefficient" | "recurringAnchorDay" | "amount" | "currency" | "income"
    > & { recurringEndDate: number | null }
) {
    return uuidV5(
        JSON.stringify([
            source.recurringType,
            source.recurringCoefficient,
            source.recurringAnchorDay,
            source.recurringEndDate,
            source.amount,
            source.currency,
            source.income,
        ]),
        OCCURRENCE_NAMESPACE
    );
}

// Count advances across handovers and different batch sizes. A moved carrier starts a new series even if its
// anchor stayed the same. Compare with its own generated instant, never a date reconstructed in this device's zone.
function occurrencePeriod(
    source: OccurrenceSource,
    step: number,
    holding: Date,
    now: Date,
    anchor: number
): string | null {
    const type = source.recurringType;
    if (type !== RECURRING_TYPE.weekly && type !== RECURRING_TYPE.monthly && type !== RECURRING_TYPE.yearly) {
        return null;
    }
    const previous = readOccurrencePeriod(source.occurrencePeriod);
    const rule = occurrenceRule({
        ...source,
        recurringAnchorDay: anchor,
        recurringEndDate: source.recurringEndDate?.getTime() ?? null,
    });
    const date = source.date.getTime();
    const continued =
        previous?.rule === rule && previous.date === date && previous.anchor === source.recurringAnchorDay;
    const slot = continued
        ? `${rule}/${previous.start}/${previous.step + step}/${previous.root}`
        : `${rule}/${date}/${step}/${source.id}`;
    return `${holding.getTime()}:${now.getTime()}:${anchor}|${slot}`;
}

export function occurrenceRow(
    source: OccurrenceSource,
    holding: Date,
    carriesSchedule: boolean,
    now: Date,
    zone: LedgerZone = DEVICE_ZONE,
    step?: number
) {
    const { day, month } = zonedCalendar(zone).calendar(holding);
    const anchor = anchorDayOf(source, zone);
    return {
        accountId: source.accountId,
        amount: source.amount,
        categoryId: source.categoryId,
        currency: source.currency,
        customColor: source.customColor,
        date: holding,
        day,
        deletedAt: null,
        details: source.details,
        emoji: source.emoji,
        exchangeRateType: source.exchangeRateType ?? "official",
        icon: source.icon,
        id: occurrenceId(source.id, holding),
        imageColor: source.imageColor,
        imageKey: source.imageKey,
        imageUri: source.imageUri,
        income: source.income,
        month,
        note: source.note,
        occurrencePeriod: step === undefined ? null : occurrencePeriod(source, step, holding, now, anchor),
        onceRecurring: true,
        recurringAnchorDay: carriesSchedule ? anchor : null,
        recurringCoefficient: carriesSchedule ? source.recurringCoefficient : 1,
        recurringEndDate: carriesSchedule ? source.recurringEndDate : null,
        recurringType: carriesSchedule ? source.recurringType : RECURRING_TYPE.none,
        reminderLeadDays: carriesSchedule ? source.reminderLeadDays : null,
        updatedAt: now,
    };
}

// Each occurrence is canonicalized at ITS OWN date, or January's payment is priced at December's rate.
export const canonicalOccurrence = Effect.fn("Occurrence.canonicalOccurrence")(function* canonicalOccurrence<
    E,
    Row extends { amount: number; currency: string | null; date: Date; exchangeRateType: string | null },
>(lookup: RateLookup<E>, row: Row, displayCurrency: string) {
    const canonical = yield* canonicalUsd(lookup, {
        amount: row.amount,
        currency: row.currency,
        date: row.date,
        displayCurrency,
        exchangeRate: null,
        exchangeRateType: recurrenceRateType(row.exchangeRateType),
    });
    return { ...row, ...canonical };
});

// Anchored at the next occurrence after today, so a stale carrier resumes forward instead of back-charging. A
// future-dated carrier is the pending charge itself, so removing it means stop: no successor.
export function successorRow(carrier: OccurrenceSource, now: Date, zone: LedgerZone = DEVICE_ZONE) {
    const { startOfDay } = zonedCalendar(zone);
    if (!carrier.onceRecurring || carrier.recurringType === RECURRING_TYPE.none) {
        return null;
    }
    if (startOfDay(carrier.date).getTime() > startOfDay(now).getTime()) {
        return null;
    }
    const landing = nextLandingStep(
        carrier.date,
        carrier.recurringType,
        carrier.recurringCoefficient,
        carrier.recurringEndDate,
        now,
        anchorDayOf(carrier, zone),
        zone
    );
    return landing == null ? null : occurrenceRow(carrier, landing.date, true, now, zone, landing.step);
}
