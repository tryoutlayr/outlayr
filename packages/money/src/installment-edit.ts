import * as Effect from "effect/Effect";

import { decimalsFor, isUsdValued } from "./currency";
import { utcDateString } from "./dates";
import { EVERY_OPTIONS } from "./installment-draft";
import type { EveryOption } from "./installment-draft";
import { termsFromPlan } from "./installment-terms";
import { generateSchedule, splitTotal } from "./installments";
import type { InstallmentStanding, ScheduledInstallment } from "./installments";
import type { RateLookup } from "./rates";
import { roundMoney } from "./round";
import { uuidV5 } from "./uuid5";
import { DEVICE_ZONE, toPickerDate, zonedCalendar } from "./zoned-calendar";
import type { LedgerZone } from "./zoned-calendar";

export interface EditableInstallment extends ScheduledInstallment {
    fee: number;
    id: string;
}

type Standing = InstallmentStanding<EditableInstallment>;

export interface PlanLayout {
    /** Every installment the plan ends up with, the paid ones included and the upfront left out. */
    count: number;
    every: EveryOption;
    /** Moves the pending installments to start here; null keeps the dates they have. */
    firstDue: Date | null;
}

export interface PlanEdit extends PlanLayout {
    /** What the plan adds up to, in its own currency. */
    price: number;
}

export type PlanEditProblem =
    | { kind: "all-paid" }
    | { kind: "count-below-paid"; minimum: number }
    | { kind: "due-before-paid"; paidUntil: Date }
    | { kind: "nothing-left" }
    | { kind: "price-below-paid"; minimum: number };

export interface EditedInstallment extends ScheduledInstallment {
    id: string;
}

export interface EditedPlan {
    dropped: string[];
    /** Where the late fees of a dropped installment go, so they stay owed. */
    feesTo: string | null;
    /** The whole schedule, in the order payments cover it. */
    rows: EditedInstallment[];
}

const INSTALLMENT_NAMESPACE = "6b0c1f0e-2f0a-4c55-8a55-6f6f1c3f2d17";

// Two devices adding the same installment offline must write one row, so its id comes from the pair.
const addedInstallmentId = (planId: string, sequence: number) => uuidV5(`${planId}:${sequence}`, INSTALLMENT_NAMESPACE);

const minorOf = (amount: number, currency: string) => Math.round(amount * 10 ** decimalsFor(currency));

const sumMinor = (rows: readonly Standing[], currency: string) =>
    rows.reduce((sum, { row }) => sum + minorOf(row.amount, currency), 0);

/** What was paid of the price itself. A payment covers an installment's late fee before its amount. */
export const paidPrincipal = (rows: readonly Standing[], currency: string) =>
    rows.reduce(
        (sum, { covered, row }) => sum + Math.max(minorOf(covered, currency) - minorOf(row.fee, currency), 0),
        0
    ) /
    10 ** decimalsFor(currency);

/** Numbers a schedule as its reader counts it: a deleted installment leaves a gap in the stored sequences. */
export function numbered<Row extends ScheduledInstallment>(rows: readonly Row[]): Row[] {
    let position = 0;
    return rows.map((row) => {
        if (row.sequence === 0) {
            return row;
        }
        position += 1;
        return { ...row, sequence: position };
    });
}

const DAY_MS = 86_400_000;

/** The layout a plan already has, for an editor to start from. */
export function planLayout(rows: readonly Standing[], zone: LedgerZone = DEVICE_ZONE): PlanLayout {
    const cuotas = rows.map(({ row }) => row).filter((row) => row.sequence > 0);
    const { every } = termsFromPlan(cuotas.map((row) => ({ ...row, dueDate: toPickerDate(row.dueDate, zone) })));
    return { count: cuotas.length, every: every ?? nearestEvery(cuotas), firstDue: null };
}

/** Whether an editor left the layout it opened with alone, so a rename does not spread an installment out again. */
export const sameLayout = (opened: PlanLayout, layout: PlanLayout): boolean =>
    opened.count === layout.count &&
    opened.every === layout.every &&
    opened.firstDue?.getTime() === layout.firstDue?.getTime();

// Dates moved by hand match no cadence, so a new installment follows the usual gap between them.
function nearestEvery(rows: readonly ScheduledInstallment[]): EveryOption {
    const due = rows.map((row) => row.dueDate.getTime());
    const gap = (Math.max(...due) - Math.min(...due)) / DAY_MS / Math.max(1, due.length - 1);
    if (due.length < 2 || gap > 22) {
        return "monthly";
    }
    return gap < 11 ? "weekly" : "days14";
}

/**
 * What a plan adds up to once its purchase costs `amount`, in the purchase's own currency. The same amount keeps any
 * interest over the price; a new one is the new total.
 */
export function totalAfter(
    rows: readonly Standing[],
    purchase: { amount: number; currency: string },
    amount: number,
    currency: string
): number {
    const scale = 10 ** decimalsFor(currency);
    const scheduled = sumMinor(rows, currency) / scale;
    if (purchase.currency !== currency) {
        return purchase.amount > 0
            ? roundMoney((scheduled * amount) / purchase.amount, decimalsFor(currency))
            : scheduled;
    }
    return amount === purchase.amount ? Math.max(scheduled, amount) : amount;
}

interface PurchasePrice {
    amount: number;
    amountUsd: number | null;
    /** Null means the plan's own currency. */
    currency: string | null;
    date: Date;
}

/**
 * What a plan adds up to after its purchase changed. A purchase moved to another currency is a new price, worth its
 * frozen USD in the plan's currency; null when no rate can say.
 */
export const followedTotal = Effect.fn("InstallmentEdit.followedTotal")(function* followedTotal<E>(
    lookup: RateLookup<E>,
    rows: readonly Standing[],
    previous: Pick<PurchasePrice, "amount" | "currency">,
    current: PurchasePrice,
    currency: string
) {
    if (current.currency === previous.currency) {
        const from = { amount: previous.amount, currency: previous.currency ?? currency };
        return totalAfter(rows, from, current.amount, currency);
    }
    if (current.currency === null || current.currency === currency) {
        return current.amount;
    }
    if (current.amountUsd === null) {
        return null;
    }
    if (isUsdValued(currency)) {
        return roundMoney(current.amountUsd, decimalsFor(currency));
    }
    const quote = yield* lookup(currency, "official", utcDateString(current.date.getTime()));
    return quote === null ? null : roundMoney(current.amountUsd * quote.rate, decimalsFor(currency));
});

function datesFrom(start: Date, every: EveryOption, count: number, zone: LedgerZone): Date[] {
    return generateSchedule(
        {
            amount: { each: 1 },
            count,
            currency: "USD",
            firstDue: start,
            interval: EVERY_OPTIONS[every],
            purchaseDay: start,
        },
        zone
    ).map((row) => row.dueDate);
}

/** The dates after the ones a plan has. A monthly plan aims for its latest day, which a short month clamps. */
function datesAfter(due: readonly Date[], every: EveryOption, count: number, zone: LedgerZone): Date[] {
    const last = due.at(-1);
    if (last === undefined || count <= 0) {
        return [];
    }
    if (every === "monthly") {
        const { parts, startOfLocalDay } = zonedCalendar(zone);
        const days = due.map((date) => parts(date.getTime()).date);
        const anchored = due.slice(days.indexOf(Math.max(...days)));
        const dates = datesFrom(anchored[0] ?? last, every, anchored.length + count, zone);
        if (anchored.every((date, index) => startOfLocalDay(date.getTime()) === dates[index]?.getTime())) {
            return dates.slice(anchored.length);
        }
    }
    return datesFrom(last, every, count + 1, zone).slice(1);
}

/**
 * Lays a plan out again around what is already paid. The upfront and every covered installment keep their amount and
 * date, and the rest of the price is split over the pending ones. Payments are never touched: they cover the new
 * schedule oldest first, as they covered the old one.
 */
export function editedPlan(
    planId: string,
    standing: readonly Standing[],
    edit: PlanEdit,
    currency: string,
    zone: LedgerZone = DEVICE_ZONE
): EditedPlan | { problem: PlanEditProblem } {
    const scale = 10 ** decimalsFor(currency);
    const kept = standing.filter(({ row, status }) => row.sequence === 0 || status === "paid");
    const pending = standing.filter((each) => !kept.includes(each));
    const paidCount = kept.filter(({ row }) => row.sequence > 0).length;
    const partlyPaid = minorOf(paidPrincipal(pending, currency), currency);

    const rest = minorOf(edit.price, currency) - sumMinor(kept, currency);
    if (rest < partlyPaid) {
        return {
            problem: { kind: "price-below-paid", minimum: (sumMinor(kept, currency) + partlyPaid) / scale },
        };
    }
    const minimum = paidCount + (partlyPaid > 0 ? 1 : 0);
    if (edit.count < minimum) {
        return { problem: { kind: "count-below-paid", minimum } };
    }
    const left = edit.count - paidCount;
    if (left === 0 && rest > 0) {
        return { problem: { kind: "all-paid" } };
    }
    // A plan whose installments were all deleted has no date to continue from.
    if (rest < left || (standing.length === 0 && edit.firstDue === null)) {
        return { problem: { kind: "nothing-left" } };
    }

    const paidUntil = kept.at(-1)?.row.dueDate;
    const { startOfLocalDay } = zonedCalendar(zone);
    if (
        left > 0 &&
        edit.firstDue !== null &&
        paidUntil !== undefined &&
        startOfLocalDay(edit.firstDue.getTime()) < startOfLocalDay(paidUntil.getTime())
    ) {
        return { problem: { kind: "due-before-paid", paidUntil } };
    }

    let amounts: number[] = [];
    let dates: Date[] = [];
    if (left > 0) {
        const untouched = left === pending.length && rest === sumMinor(pending, currency);
        amounts = untouched ? pending.map(({ row }) => row.amount) : splitTotal(rest / scale, left, currency);
        const cuotas = standing.filter(({ row }) => row.sequence > 0);
        const due = (cuotas.length > 0 ? cuotas : standing).map(({ row }) => row.dueDate);
        dates =
            edit.firstDue === null
                ? [
                      ...pending.slice(0, left).map(({ row }) => row.dueDate),
                      ...datesAfter(due, edit.every, left - pending.length, zone),
                  ]
                : datesFrom(edit.firstDue, edit.every, left, zone);
    }

    // A partly paid installment is the last to go, then one with a late fee, since the fee was charged for that one.
    const claim = ({ covered, row }: Standing) => {
        if (covered > 0) {
            return 0;
        }
        return row.fee > 0 ? 1 : 2;
    };
    const staying = new Set([...pending].sort((a, b) => claim(a) - claim(b)).slice(0, left));
    const survivors = pending.filter((each) => staying.has(each));
    const lastSequence = Math.max(0, ...standing.map(({ row }) => row.sequence));
    const relaid = dates.map((dueDate, index) => {
        const survivor = survivors[index]?.row;
        const sequence = survivor?.sequence ?? lastSequence + 1 + index - survivors.length;
        return {
            amount: amounts[index] ?? 0,
            dueDate,
            id: survivor?.id ?? addedInstallmentId(planId, sequence),
            sequence,
        };
    });
    const rows = [
        ...kept.map(({ row: { amount, dueDate, id, sequence } }) => ({ amount, dueDate, id, sequence })),
        ...relaid,
    ];
    return {
        dropped: pending.filter((each) => !staying.has(each)).map(({ row }) => row.id),
        feesTo: rows.at(-1)?.id ?? null,
        rows,
    };
}
