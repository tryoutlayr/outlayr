import { DAY_MS, filedOn, fromWall, isoDay, wallDay, wallNoon } from "./ledger-zone";
import type { OffsetAt } from "./ledger-zone";
import { occurrenceRow } from "./occurrence";
import { RECURRING_TYPE, stepWall } from "./recurrence";

const MAX_STEPS = 1000;

export interface ScheduleClock {
    now: number;
    offsetAt: OffsetAt;
    today: string;
}

export interface Chain {
    anchor: number;
    endDay: string | null;
    every: number;
    /** The carrier's wall instant. */
    start: number;
    type: number;
}

export interface Charge {
    /** The instant the back-fill would write it at, which its occurrence id derives from. */
    at: number;
    day: string;
}

interface ChainSource {
    date: number;
    recurringAnchorDay?: number | null | undefined;
    recurringCoefficient: number;
    recurringEndDate: number | null;
    recurringType: number;
}

type OccurrenceSource = Parameters<typeof occurrenceRow>[0];

/** The row a chain copies its charges from. */
export type ChargeSource = ChainSource &
    Omit<
        OccurrenceSource,
        "date" | "id" | "imageUri" | "occurrencePeriod" | "recurringAnchorDay" | "recurringEndDate" | "reminderLeadDays"
    > & { localId: string };

/** What a row keeps of its schedule once another charge carries it. */
export const RETIRED = {
    recurringAnchorDay: null,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: RECURRING_TYPE.none,
};

const dayAfter = (day: string) => wallDay(new Date(wallNoon(day) + DAY_MS));

export const isCarrier = (row: {
    deletedAt: number | null;
    feeForId?: string | null | undefined;
    installmentId?: string | null | undefined;
    recurringType: number;
    transferId?: string | null | undefined;
}) =>
    row.deletedAt === null &&
    row.recurringType > RECURRING_TYPE.none &&
    !row.feeForId &&
    !row.transferId &&
    !row.installmentId;

export function* walk(chain: Chain): Generator<number> {
    let holding = chain.start;
    for (let step = 0; step < MAX_STEPS; step += 1) {
        const next = stepWall(holding, chain.type, chain.every, chain.anchor);
        if (next === null || next <= holding || (chain.endDay !== null && wallDay(new Date(next)) > chain.endDay)) {
            return;
        }
        yield next;
        holding = next;
    }
}

export const chainOf = (seed: ChainSource, offsetAt: OffsetAt): Chain => {
    const start = seed.date + offsetAt(seed.date);
    return {
        anchor: seed.recurringAnchorDay ?? new Date(start).getUTCDate(),
        endDay: seed.recurringEndDate === null ? null : isoDay(seed.recurringEndDate, offsetAt(seed.recurringEndDate)),
        every: seed.recurringCoefficient,
        start,
        type: seed.recurringType,
    };
};

export const chargeAt = (wallMs: number, offsetAt: OffsetAt): Charge => ({
    at: fromWall(wallMs, offsetAt),
    day: wallDay(new Date(wallMs)),
});

/** The first charge landing on or after `day`. */
export function firstFrom(chain: Chain, day: string, offsetAt: OffsetAt): Charge | null {
    for (const wallMs of walk(chain)) {
        if (wallDay(new Date(wallMs)) >= day) {
            return chargeAt(wallMs, offsetAt);
        }
    }
    return null;
}

export type ScheduleState = "active" | "paused" | "stopped";

export interface Standing {
    chain: Chain;
    /** Charges on or before today that no entry covers yet, oldest first. */
    due: readonly Charge[];
    next: Charge | null;
    state: ScheduleState;
}

/** Where a chain stands today. A paused one waits on the charge its pause wrote, if any. */
export function standingOf(
    { now, offsetAt, today }: ScheduleClock,
    seed: ChainSource,
    pause: { carrier: { date: number } | null } | null
): Standing {
    const chain = chainOf(seed, offsetAt);
    if (pause) {
        const { carrier } = pause;
        const next = carrier && { at: carrier.date, day: isoDay(carrier.date, offsetAt(carrier.date)) };
        return { chain, due: [], next, state: "paused" };
    }
    const due: Charge[] = [];
    let next: Charge | null = null;
    if (seed.date > now) {
        const day = isoDay(seed.date, offsetAt(seed.date));
        next = chain.endDay !== null && day > chain.endDay ? null : { at: seed.date, day };
    } else {
        for (const wallMs of walk(chain)) {
            const charge = chargeAt(wallMs, offsetAt);
            if (charge.day > today) {
                next = charge;
                break;
            }
            due.push(charge);
        }
    }
    return { chain, due, next, state: next === null && due.length === 0 ? "stopped" : "active" };
}

/** A charge of the chain under the id native's back-fill derives for it, so a phone sweeping later upserts it. */
export function chargeRow(seed: ChargeSource, charge: Charge, carries: boolean, at: number, offsetAt: OffsetAt) {
    const filed = filedOn(charge.at, offsetAt);
    return {
        ...occurrenceRow(
            {
                ...seed,
                date: new Date(seed.date),
                id: seed.localId,
                imageUri: null,
                recurringAnchorDay: chainOf(seed, offsetAt).anchor,
                recurringEndDate: seed.recurringEndDate === null ? null : new Date(seed.recurringEndDate),
                reminderLeadDays: null,
            },
            new Date(charge.at),
            carries,
            new Date(at)
        ),
        day: new Date(filed.day),
        month: new Date(filed.month),
    };
}

/** The charge after one the chain already reached. */
export const chargeAfter = (chain: Chain, charge: Pick<Charge, "at">, offsetAt: OffsetAt): Charge | null => {
    const [first] = walk({ ...chain, start: charge.at + offsetAt(charge.at) });
    return first === undefined ? null : chargeAt(first, offsetAt);
};

export type PauseMode = "next" | "open" | "until";

/** The charge a pause resumes on. Null when it waits for the person, or nothing is left to skip to. */
export function resumeCharge(
    { offsetAt, today }: Pick<ScheduleClock, "offsetAt" | "today">,
    { chain, next }: Pick<Standing, "chain" | "next">,
    mode: PauseMode,
    until: string
): Charge | null {
    if (mode === "open") {
        return null;
    }
    if (mode === "next") {
        return next === null ? null : chargeAfter(chain, next, offsetAt);
    }
    const day = until > today ? until : dayAfter(today);
    if (next !== null && next.day >= day) {
        return next;
    }
    return firstFrom(chain, day, offsetAt);
}

/** The first charge after today that a pause's seed picks back up at. */
export function resumedCharge(
    { offsetAt, today }: Pick<ScheduleClock, "offsetAt" | "today">,
    seed: ChainSource
): Charge | null {
    const chain = chainOf(seed, offsetAt);
    const tomorrow = dayAfter(today);
    // A walk starts after its seed, and the seed of a pause is the charge it withdrew, which may still be ahead.
    const withdrawn = chargeAt(chain.start, offsetAt);
    return withdrawn.day >= tomorrow ? withdrawn : firstFrom(chain, tomorrow, offsetAt);
}
